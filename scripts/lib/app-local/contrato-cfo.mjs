export function validChat(chat) {
  if (!chat || typeof chat.busy !== "boolean" || typeof chat.preview !== "boolean") return false;
  if (typeof chat.revision !== "string" || !(chat.threadId === null || typeof chat.threadId === "string")) return false;
  if (chat.preview ? typeof chat.reference !== "string" : chat.reference !== null) return false;
  if (chat.count !== null && !(Number.isSafeInteger(chat.count) && chat.count >= 0)) return false;
  if (chat.progress !== null && !(Array.isArray(chat.progress) && chat.progress.every(name => typeof name === "string"))) return false;
  if (chat.proposals !== null && !(Array.isArray(chat.proposals) && chat.proposals.every(p =>
    typeof p?.id === "string" && (p.unreadable === true || (typeof p.pregunta === "string" && typeof p.respuesta === "string"))))) return false;
  const thread = chat.conversation;
  return thread === null || (typeof thread?.ok === "boolean" && (thread.ok || typeof thread.motivo === "string") &&
    (thread.vueltas == null || (Array.isArray(thread.vueltas) && thread.vueltas.every(v => typeof v?.respuesta === "string" &&
      (typeof v.pregunta === "string" || typeof v.junta === "string")))));
}
