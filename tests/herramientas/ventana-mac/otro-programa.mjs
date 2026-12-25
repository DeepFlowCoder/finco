// A program that is not finco, for the window harness's «otro-en-el-puerto» and «ya-encendida-otro» scenarios: it
// listens on 127.0.0.1 at the port it is given, answers every request with its own page and prints `listening` once and
// `request` for each request.
import http from "node:http";

const server = http.createServer((request, response) => {
  process.stdout.write("request\n");
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  response.end("<!doctype html><title>otro programa</title><p>otro programa</p>");
});
server.listen(Number(process.argv[2]), "127.0.0.1", () => process.stdout.write("listening\n"));
