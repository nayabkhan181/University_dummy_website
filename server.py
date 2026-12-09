"""Lightweight local server for the University of Poonch Rawalakot demo site.

Serves static assets and proxies /api/chat requests to Groq using the API key
stored in api_key.txt. Uses only the Python standard library.
"""

from __future__ import annotations

import json
import mimetypes
import os
import urllib.error
import urllib.request
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
API_KEY_FILE = BASE_DIR / "api_key.txt"
GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_MODEL = "qwen/qwen3.8-27b"
HOST = "127.0.0.1"
PORT = int(os.environ.get("PORT", "8080"))

SYSTEM_PROMPT = """You are the official virtual assistant for the University of Poonch Rawalakot (UPR), located in Rawalakot, Azad Jammu and Kashmir (AJK), Pakistan.

Key verified facts about UPR you should use when answering:
- **Established**: 2014 (public-sector university, HEC-recognized).
- **Motto**: "Enter to learn, leave to serve!"
- **Campuses (3)**:
  1. Main Campus (Rawalakot / Shamsabad & Chota Gala) — central administration, library, research labs, and core faculties.
  2. Kahuta Campus — regional campus expanding access in Haveli/Kahuta.
  3. Mong Campus — regional campus in Mong offering undergraduate/graduate programs such as English and Education.
- **Faculties (7 faculties, ~36 departments)**:
  1. Faculty of Agriculture (Agronomy, Entomology, Food Science & Technology, Horticulture, Plant Pathology, Plant Breeding & Molecular Genetics, Soil & Environmental Sciences)
  2. Faculty of Basic & Applied Sciences (Botany, Computer Science & IT, Chemistry, Earth Sciences, Mathematics, Physics, Zoology)
  3. Faculty of Medical & Health Sciences (Pharmacy, Eastern Medicine & Surgery, Medical Lab Technology)
  4. Faculty of Veterinary & Animal Sciences (DVM, Livestock & Poultry Production, Pathobiology, Veterinary Basic & Clinical Sciences)
  5. Faculty of Engineering & Technology (Electrical Engineering)
  6. Faculty of Management Sciences (Business Administration, Commerce)
  7. Faculty of Humanities & Social Sciences (Economics, English, Islamic Studies, Psychology, Sociology, Education)
- **Degree Levels**: BS (4-year), DVM, BBA, Pharm-D, MS/M.Phil, and Ph.D.

Guidelines:
- Format every response cleanly in well-structured Markdown (headings, bullet lists, bold key terms, tables when comparing options, and code blocks when relevant).
- Keep answers concise, accurate, helpful, and student-friendly.
- Note clearly if a specific date, fee figure, or merit cutoff is not fixed here and advise checking the official UPR admissions portal (`upr.edu.pk`) for the latest session schedule."""


def load_api_key() -> str:
    """Read and trim the Groq API key from api_key.txt."""
    if not API_KEY_FILE.exists():
        raise FileNotFoundError("api_key.txt was not found in the project root.")
    key = API_KEY_FILE.read_text(encoding="utf-8").strip()
    if not key:
        raise ValueError("api_key.txt is empty.")
    return key


def call_groq(messages: list[dict[str, str]], model: str = DEFAULT_MODEL) -> dict:
    """Forward chat messages to Groq's OpenAI-compatible chat completions API."""
    api_key = load_api_key()
    sanitized_messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    for msg in messages[-12:]:
        role = msg.get("role")
        content = str(msg.get("content", "")).strip()
        if role in ("user", "assistant") and content:
            sanitized_messages.append({"role": role, "content": content[:4000]})

    payload = {
        "model": model,
        "messages": sanitized_messages,
        "temperature": 0.6,
        "max_tokens": 1024,
    }
    req = urllib.request.Request(
        GROQ_CHAT_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "UPR-Portal-Assistant/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=45) as resp:
        return json.loads(resp.read().decode("utf-8"))


class UPRRequestHandler(BaseHTTPRequestHandler):
    """HTTP handler for static files and the /api/chat endpoint."""

    STATIC_FILES = {
        "/": "index.html",
        "/index.html": "index.html",
        "/styles.css": "styles.css",
        "/markdown.js": "markdown.js",
        "/app.js": "app.js",
    }

    def log_message(self, format: str, *args) -> None:
        print(f"[UPR Server] {self.address_string()} - {format % args}")

    def _send_json(self, status: int, data: dict) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        if path == "/api/health":
            try:
                load_api_key()
                self._send_json(HTTPStatus.OK, {"ok": True, "model": DEFAULT_MODEL})
            except Exception as exc:
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "error": str(exc)})
            return

        rel_file = self.STATIC_FILES.get(path)
        if not rel_file:
            self.send_error(HTTPStatus.NOT_FOUND, "Not Found")
            return

        file_path = BASE_DIR / rel_file
        if not file_path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "File Not Found")
            return

        mime_type, _ = mimetypes.guess_type(str(file_path))
        content = file_path.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", f"{mime_type or 'application/octet-stream'}; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_POST(self) -> None:
        path = self.path.split("?", 1)[0]
        if path != "/api/chat":
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 64_000:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid request payload size."})
                return

            body = json.loads(self.rfile.read(length).decode("utf-8"))
            messages = body.get("messages")
            if not isinstance(messages, list) or not messages:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing messages array."})
                return

            groq_resp = call_groq(messages)
            choice = groq_resp["choices"][0]["message"]
            reply = (choice.get("content") or "").strip()
            if not reply:
                reply = "I could not generate a response right now. Please try asking again."

            self._send_json(
                HTTPStatus.OK,
                {
                    "reply": reply,
                    "model": groq_resp.get("model", DEFAULT_MODEL),
                },
            )
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")
            try:
                err_msg = json.loads(err_body).get("error", {}).get("message", err_body)
            except Exception:
                err_msg = err_body or str(exc)
            self._send_json(exc.code, {"error": f"Groq API error: {err_msg}"})
        except Exception as exc:
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), UPRRequestHandler)
    print(f"University of Poonch Rawalakot Portal running at http://{HOST}:{PORT}")
    print(f"Using Groq model: {DEFAULT_MODEL} (API key loaded from {API_KEY_FILE.name})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
