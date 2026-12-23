"""Reads the code of an .apworld, and lists what someone should look at before using it.

It never runs any of it. What it finds is where to look, and not proof of anything: many
good games write files or talk to their game, and bad code can be hidden from this.
"""

import ast
import hashlib
import importlib.util
import re
import zipfile
from collections import defaultdict

MAX_PLACES = 20
MAX_ADDRESSES = 40
MAX_CODE_BYTES = 20_000_000

# What code uses, by what it can do with it. Everything inside of these counts too.
NAMES = {
    "programs": """
        subprocess pty pip ensurepip os.system os.popen os.startfile os.execl os.execle
        os.execlp os.execlpe os.execv os.execve os.execvp os.execvpe os.spawnl os.spawnle
        os.spawnlp os.spawnlpe os.spawnv os.spawnve os.spawnvp os.spawnvpe os.posix_spawn
        os.posix_spawnp asyncio.create_subprocess_exec asyncio.create_subprocess_shell
        asyncio.subprocess""",
    "code": """
        eval exec compile __import__ __builtins__ builtins marshal pickle _pickle dill
        cloudpickle shelve runpy code codeop zipimport types.CodeType types.FunctionType
        importlib.util.spec_from_file_location importlib.util.module_from_spec
        importlib.machinery sys.modules sys.meta_path sys.path_hooks""",
    "secrets": "keyring getpass browser_cookie3 win32crypt",
    "hidden": """
        base64.b64decode base64.urlsafe_b64decode base64.standard_b64decode
        base64.decodebytes base64.b85decode base64.a85decode base64.b32decode
        base64.b16decode binascii.unhexlify binascii.a2b_hex binascii.a2b_base64
        codecs.decode""",
    "system": """
        ctypes cffi winreg _winreg pymem PyMemoryEditor dolphin_memory_engine psutil
        win32api win32con win32gui win32process win32event win32file pyautogui pynput
        keyboard mouse""",
    "network": """
        socket socketserver urllib.request urllib3 http.client http.server requests httpx
        aiohttp websockets websocket ftplib smtplib telnetlib paramiko xmlrpc webbrowser
        asyncio.open_connection asyncio.start_server""",
    "files": """
        shutil.rmtree shutil.move shutil.copy shutil.copy2 shutil.copyfile shutil.copytree
        shutil.unpack_archive os.remove os.unlink os.rename os.renames os.replace os.rmdir
        os.removedirs os.truncate os.chmod os.symlink os.link""",
}
KIND_OF = {name: kind for kind, names in NAMES.items() for name in names.split()}
BUILTINS = {"eval", "exec", "compile", "__import__", "__builtins__", "open", "getattr"}
# Looking something up in these by a name that is made up while running hides it.
MODULES_TO_SEARCH = {"os", "sys", "subprocess", "builtins", "__builtins__", "importlib"}
# On anything, as what it is called on isn't known.
FILE_METHODS = {"write_text", "write_bytes", "unlink", "rmdir", "extractall", "touch"}
WRITING_MODE = re.compile(r"(?=.*[wax+])[rwaxbt+]{1,4}")

SECRET_TEXT = re.compile(
    r"login data|local state|cookies\.sqlite|logins\.json|key4\.db|wallet\.dat|id_rsa"
    r"|id_ed25519|\.ssh\b|\.aws\b|leveldb|discord(app)?\.com/api/webhooks"
    r"|api\.telegram\.org|pastebin\.com|webhook\.site",
    re.IGNORECASE,
)
PACKED_TEXT = re.compile(r"[A-Za-z0-9+/=_\-\s\\]{1000,}")
ADDRESS = re.compile(r"\b(?:https?|wss?|ftp)://([\w.\-]+(?::\d+)?)", re.IGNORECASE)
# Makes code look like something else than it is.
MISLEADING = re.compile("[\u202a-\u202e\u2066-\u2069]")
FAR_AWAY = re.compile(r"\S[ \t]{150,}\S")

PROGRAM_ENDS = (
    ".exe .dll .so .dylib .pyd .msi .scr .com .bat .cmd .ps1 .vbs .sh .jar .lnk .whl .pyz"
    " .zip .7z .rar .tar .gz .apworld"
).split()
PROGRAM_STARTS = (b"MZ", b"\x7fELF", b"\xcf\xfa\xed\xfe", b"\xca\xfe\xba\xbe")
OTHER_CODE_ENDS = (".pyc", ".lua", ".js", ".cs", ".c", ".cpp", ".rs")


def clean(text: str, length: int) -> str:
    """Without what can't be seen, as it is shown on a page."""
    seen = "".join(char if char.isprintable() else "\N{REPLACEMENT CHARACTER}" for char in text)
    return seen if len(seen) <= length else f"{seen[:length]}…"


class Findings:
    def __init__(self) -> None:
        self.places: dict[str, dict[tuple[str, int], tuple[str, bool]]] = defaultdict(dict)
        self.addresses: set[str] = set()

    def add(
        self, kind: str, file: str, line: int = 0, code: str = "", is_immediate: bool = False
    ) -> None:
        places = self.places[kind]
        before = places.get((file, line))
        places[file, line] = (code, is_immediate or (before is not None and before[1]))

    def list(self) -> list[dict]:
        found = []
        for kind in [*NAMES, "included", "unread"]:
            places = sorted(
                self.places[kind].items(), key=lambda one: (not one[1][1], one[0])
            )
            if places:
                found.append(
                    {
                        "kind": kind,
                        "count": len(places),
                        "places": [
                            {
                                "file": clean(file, 200),
                                "line": line or None,
                                "code": clean(code.strip().replace("\t", " "), 200),
                                "isImmediate": is_immediate,
                            }
                            for (file, line), (code, is_immediate) in places[:MAX_PLACES]
                        ],
                    }
                )
        return found


def kind_of(name: str) -> str | None:
    """Also of what is inside of something that is listed."""
    parts = name.split(".")
    for end in range(len(parts), 0, -1):
        if kind := KIND_OF.get(".".join(parts[:end])):
            return kind
    return None


def read_imports(tree: ast.AST) -> dict[str, set[str]]:
    """What the names in a file stand for. Those of its own game are left out."""
    names = defaultdict(set)
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for one in node.names:
                name = one.name if one.asname else one.name.split(".")[0]
                names[one.asname or name].add(name)
        elif isinstance(node, ast.ImportFrom) and not node.level and node.module:
            for one in node.names:
                names[one.asname or one.name].add(f"{node.module}.{one.name}")
    return names


class CodeReader:
    """Goes through one file without recursion, as code can be nested very deeply."""

    def __init__(self, file: str, text: str, findings: Findings) -> None:
        self.file = file
        self.lines = text.split("\n")
        self.findings = findings
        self.tree = ast.parse(text)
        self.imports = read_imports(self.tree)

    def report(self, kind: str, node: ast.AST, is_immediate: bool = False) -> None:
        line = node.lineno
        code = self.lines[line - 1] if line <= len(self.lines) else ""
        self.findings.add(kind, self.file, line, code, is_immediate)

    def names_of(self, node: ast.AST) -> set[str]:
        """What something like os.path.join is, whatever it was imported as."""
        parts = []
        while isinstance(node, ast.Attribute):
            parts.append(node.attr)
            node = node.value
        if not isinstance(node, ast.Name):
            return set()
        roots = set(self.imports.get(node.id, ()))
        if not roots and node.id in BUILTINS:
            roots = {node.id}
        return {".".join([root, *reversed(parts)]) for root in roots}

    def read_import(self, node: ast.Import | ast.ImportFrom) -> None:
        if isinstance(node, ast.Import):
            names = [one.name for one in node.names]
        elif node.level or not node.module:
            return
        else:
            names = [f"{node.module}.{one.name}" for one in node.names]
        for name in names:
            if kind := kind_of(name):
                self.report(kind, node)

    def read_call(self, node: ast.Call, is_immediate: bool) -> None:
        names = self.names_of(node.func)
        values = [arg.value if isinstance(arg, ast.Constant) else None for arg in node.args]
        modes = [key.value for key in node.keywords if key.arg == "mode"]
        mode = modes[0].value if modes and isinstance(modes[0], ast.Constant) else None
        if names & {"open", "io.open", "os.fdopen", "codecs.open"}:
            if len(values) > 1:
                mode, is_given = values[1], True
            else:
                is_given = bool(modes)
            if is_given and (not isinstance(mode, str) or WRITING_MODE.fullmatch(mode)):
                self.report("files", node, is_immediate)
        elif isinstance(node.func, ast.Attribute):
            if node.func.attr == "open":
                mode = values[0] if values and mode is None else mode
                if isinstance(mode, str) and WRITING_MODE.fullmatch(mode):
                    self.report("files", node, is_immediate)
            elif node.func.attr in FILE_METHODS:
                self.report("files", node, is_immediate)
        if "importlib.import_module" in names:
            first = node.args[0] if node.args else None
            if isinstance(first, ast.JoinedStr) and first.values:
                first = first.values[0]
            name = first.value if isinstance(first, ast.Constant) else None
            is_whole = first is not None and first is node.args[0]
            # Relative ones are the game's own.
            if isinstance(name, str) and not is_whole and not name.startswith("."):
                name = None
            kind = kind_of(name) if isinstance(name, str) else "code"
            if kind:
                self.report(kind, node, is_immediate)
        if "getattr" in names and len(node.args) > 1 and not isinstance(values[1], str):
            if self.names_of(node.args[0]) & MODULES_TO_SEARCH:
                self.report("code", node, is_immediate)

    def read_text(self, node: ast.Constant) -> None:
        text = node.value
        if isinstance(text, bytes):
            text = text.decode("latin-1")
        if not isinstance(text, str):
            return
        self.findings.addresses.update(
            host.lower() for host in ADDRESS.findall(text) if "." in host
        )
        if SECRET_TEXT.search(text):
            self.report("secrets", node)
        if len(text) >= 1000 and " " not in text.strip() and PACKED_TEXT.fullmatch(text):
            self.report("hidden", node)

    def read(self) -> None:
        for number, line in enumerate(self.lines, 1):
            if MISLEADING.search(line) or FAR_AWAY.search(line.split("#")[0]):
                self.findings.add("hidden", self.file, number, " ".join(line.split()))
        waiting: list[tuple[ast.AST, bool, bool]] = [(self.tree, True, False)]
        while waiting:
            node, is_immediate, is_called = waiting.pop()
            if isinstance(node, (ast.Import, ast.ImportFrom)):
                self.read_import(node)
            elif isinstance(node, ast.Constant):
                self.read_text(node)
            elif isinstance(node, (ast.Name, ast.Attribute)) and isinstance(
                node.ctx, ast.Load
            ):
                kinds = {kind for name in self.names_of(node) if (kind := kind_of(name))}
                for kind in kinds:
                    self.report(kind, node, is_immediate and is_called)
                if kinds:
                    continue
            elif isinstance(node, ast.Call):
                self.read_call(node, is_immediate)
                waiting.append((node.func, is_immediate, True))
                waiting += [
                    (child, is_immediate, False)
                    for child in ast.iter_child_nodes(node)
                    if child is not node.func
                ]
                continue
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
                # What it does only happens once something calls it.
                body = node.body if isinstance(node.body, list) else [node.body]
                waiting += [(child, False, False) for child in body]
                waiting += [
                    (child, is_immediate, False)
                    for child in ast.iter_child_nodes(node)
                    if child not in body
                ]
                continue
            waiting += [
                (child, is_immediate, False) for child in ast.iter_child_nodes(node)
            ]


def analyze(path: str) -> dict:
    findings = Findings()
    code_files = 0
    code_lines = 0
    with zipfile.ZipFile(path) as archive:
        files = [one for one in archive.infolist() if not one.is_dir()]
        for info in files:
            name = info.filename
            lower = name.lower()
            if lower.endswith((".py", ".pyw")):
                code_files += 1
                try:
                    if info.file_size > MAX_CODE_BYTES:
                        raise ValueError
                    text = importlib.util.decode_source(archive.read(info))
                    code_lines += text.count("\n") + 1
                    CodeReader(name, text, findings).read()
                except (SyntaxError, ValueError, LookupError, RecursionError, MemoryError):
                    findings.add("unread", name)
                continue
            # Python doesn't use these out of a zip.
            if "/__pycache__/" in f"/{lower}":
                continue
            with archive.open(info) as file:
                start = file.read(4)
            if lower.endswith(tuple(PROGRAM_ENDS)) or start.startswith(PROGRAM_STARTS):
                findings.add("included", name)
            elif lower.endswith(OTHER_CODE_ENDS):
                findings.add("unread", name)
    with open(path, "rb") as file:
        checksum = hashlib.file_digest(file, "sha256").hexdigest()
    return {
        "findings": findings.list(),
        "addresses": [clean(one, 100) for one in sorted(findings.addresses)][:MAX_ADDRESSES],
        "fileCount": len(files),
        "codeFileCount": code_files,
        "codeLineCount": code_lines,
        "checksum": checksum,
    }
