// vision-ocr — el framework Vision de macOS leyendo una imagen, en la MISMA moneda que
// tesseract entrega: PALABRAS POSICIONADAS EN PÍXELES, con confianza.
//
// Es la mitad impura del shim. No sabe de estados de cuenta, ni de perfiles, ni de cuadres:
// recibe rutas de PNG y emite una línea JSON por página. Quien lo convierte a puntos y a la
// forma del repo es `ocr-vision.mjs` (PURO), igual que `ocr-tsv.mjs` hace con el TSV.
//
// POR QUÉ SWIFT Y NO UN BINDING. Vision es un framework de Objective-C/Swift; no hay CLI del
// sistema que lo exponga. Este archivo ES el binding, y es lo más chico que puede ser: un
// `VNRecognizeTextRequest` por imagen y su salida serializada. Lo compila `extraer-paginas`
// bajo demanda y cachea el binario por hash del fuente.
//
// LA DIFERENCIA QUE HAY QUE TENER PRESENTE AL LEER UNA CONFIANZA. Tesseract da confianza POR
// PALABRA; Vision la da POR OBSERVACIÓN, que es un renglón. Acá cada palabra hereda la
// confianza de SU renglón, y eso NO es lo mismo: un renglón con un importe roto y seis
// palabras sanas promedia hacia arriba, así que `UMBRAL_DUDA` es MENOS sensible por este
// motor. Se emite tal cual y se declara; inventar una confianza por palabra sería fabricar
// precisión que el motor no entregó.
//
// LA BANDA VERTICAL SALE DEL RENGLÓN, no de la tinta de cada palabra — la misma doctrina que
// `ocr-tsv.mjs` tuvo que reconstruir a mano desde `block_num/par_num/line_num`. Acá viene de
// arriba: la observación ES el renglón, así que todas sus palabras comparten su tope.
//
// SIN CORRECCIÓN DE IDIOMA (`usesLanguageCorrection = false`). Con ella encendida el motor
// empuja lo que lee hacia palabras del diccionario, que sobre una columna de importes es
// exactamente el canje que este proyecto no hace: cambia un token roto y ruidoso por uno
// plausible. Lo mismo con `automaticallyDetectsLanguage`: el idioma lo declara quien llama.
//
// UNA PALABRA SIN CAJA NO SE INVENTA. Cuando `boundingBox(for:)` no devuelve rectángulo, la
// palabra se DESCARTA y se cuenta en `sinCaja`. Darle la caja del renglón entero la pondría
// en una columna que no es la suya, y en este repo la columna ES el signo (SPEC-F1§A2) o la
// pertenencia al desglose (SPEC-F2§H1): una `x` inventada no es un dato de menos, es un dato
// falso.

import Foundation
import Vision
import ImageIO
import CoreGraphics

func fallar(_ msg: String) -> Never {
    FileHandle.standardError.write(("vision-ocr: " + msg + "\n").data(using: .utf8)!)
    exit(2)
}

/// Los rangos de palabra de un renglón: lo que separa una palabra de la siguiente es espacio
/// en blanco y nada más. No se parte por puntuación — `1,234.56` es UNA palabra, y partirla
/// destruiría el token que río abajo tiene que parsear como importe.
func rangosDePalabra(_ s: String) -> [Range<String.Index>] {
    var out: [Range<String.Index>] = []
    var i = s.startIndex
    while i < s.endIndex {
        if s[i].isWhitespace { i = s.index(after: i); continue }
        var j = i
        while j < s.endIndex && !s[j].isWhitespace { j = s.index(after: j) }
        out.append(i..<j)
        i = j
    }
    return out
}

var nivel = "accurate"
var idioma = "es-ES"
var minAlto: Float = 0
var rutas: [String] = []

var it = CommandLine.arguments.dropFirst().makeIterator()
while let a = it.next() {
    switch a {
    case "--nivel":
        guard let v = it.next() else { fallar("--nivel sin valor") }
        nivel = v
    case "--lang":
        guard let v = it.next() else { fallar("--lang sin valor") }
        idioma = v
    case "--min-alto":
        guard let v = it.next(), let n = Float(v) else { fallar("--min-alto sin valor numérico") }
        minAlto = n
    default: rutas.append(a)
    }
}
if rutas.isEmpty { fallar("no se pasó ninguna imagen") }
guard nivel == "accurate" || nivel == "fast" else { fallar("nivel desconocido '\(nivel)' (accurate|fast)") }

for (i, ruta) in rutas.enumerated() {
    let url = URL(fileURLWithPath: ruta)
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
        fallar("no se pudo abrir la imagen de la página \(i + 1)")
    }
    let W = Double(img.width), H = Double(img.height)

    let req = VNRecognizeTextRequest()
    req.recognitionLevel = (nivel == "fast") ? .fast : .accurate
    req.usesLanguageCorrection = false
    req.recognitionLanguages = [idioma]
    if #available(macOS 13.0, *) { req.automaticallyDetectsLanguage = false }
    // `minimumTextHeight` es una FRACCIÓN del alto de la imagen, y su default descarta el
    // cuerpo de un estado de cuenta entero. Se pasa explícito desde arriba, medido.
    if minAlto > 0 { req.minimumTextHeight = minAlto }

    do {
        try VNImageRequestHandler(cgImage: img, options: [:]).perform([req])
    } catch {
        fallar("Vision falló en la página \(i + 1)")
    }

    var palabras: [[String: Any]] = []
    var sinCaja = 0
    for obs in (req.results ?? []) {
        guard let cand = obs.topCandidates(1).first else { continue }
        let s = cand.string
        // el tope del RENGLÓN, en píxeles y con el origen arriba (Vision lo da abajo)
        let topeRenglon = (1.0 - Double(obs.boundingBox.maxY)) * H
        let conf = Int((cand.confidence * 100).rounded())
        for r in rangosDePalabra(s) {
            guard let caja = try? cand.boundingBox(for: r) else { sinCaja += 1; continue }
            let bb = caja.boundingBox
            palabras.append([
                "x": Double(bb.minX) * W,
                "y": topeRenglon,
                "x2": Double(bb.maxX) * W,
                "texto": String(s[r]),
                "conf": conf,
            ])
        }
    }

    let pagina: [String: Any] = ["pagina": i + 1, "ancho": W, "alto": H,
                                 "sinCaja": sinCaja, "palabras": palabras]
    guard let data = try? JSONSerialization.data(withJSONObject: pagina, options: []) else {
        fallar("no se pudo serializar la página \(i + 1)")
    }
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write("\n".data(using: .utf8)!)
}
