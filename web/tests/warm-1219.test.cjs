// 비즈모아 2026-12-19 후속 — 배포 뒤 엣지 캐시 워밍 스텝의 curl 인자 쪼개짐 버그.
//
// 옛 코드는 `warm "$p?_rsc=warm" "${rsc[*]}"` 로 배열을 한 문자열로 넘기고 `warm()` 안에서
// `${2:-}` 를 따옴표 없이 확장했다. 그래서 `-H 'RSC: 1'` 이 `-H`, `RSC:`, `1` 로 쪼개지고
// `1`·`text/x-component` 가 URL 로 취급돼 매 요청이 25초 타임아웃(하루 34분)됐으며 RSC 캐시는
// 비어 있었다. 여기서 지키는 것: 워크플로의 워밍 스텝을 실제로 bash 에서 돌려, 모든 curl 인자가
// 원뜻대로(헤더는 헤더로, URL 은 하나로) 넘어가는지 견본 curl 로 확인한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const web = path.join(__dirname, "..");
const repo = path.join(web, "..");
const BASE = "https://warm.example.test";
const ID = "bizinfo:PBLN_TEST";
const ENC = "bizinfo%3APBLN_TEST";
const RSC_HEADERS = ["RSC: 1", "Next-Router-Prefetch: 1", "Accept: text/x-component"];

/** 워크플로에서 `run: |` 블록을 꺼내 들여쓰기를 벗긴다 */
function warmScript(workflow) {
  const lines = workflow.split(/\r?\n/);
  let index = lines.findIndex((line) => line.includes("name: 배포 뒤 엣지 캐시 워밍"));
  assert.ok(index >= 0, "배포 뒤 엣지 캐시 워밍 스텝이 있다");
  while (index < lines.length && !/^\s*run:\s*\|\s*$/.test(lines[index])) index++;
  assert.ok(index < lines.length, "워밍 스텝에 run: | 이 있다");
  const baseIndent = lines[index].match(/^(\s*)/)[1].length;
  const body = [];
  for (index++; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim()) {
      body.push("");
      continue;
    }
    const indent = line.match(/^(\s*)/)[1].length;
    if (indent <= baseIndent) break;
    body.push(line);
  }
  const nonEmpty = body.filter((line) => line.trim());
  const strip = Math.min(...nonEmpty.map((line) => line.match(/^(\s*)/)[1].length));
  return body.map((line) => (line.trim() ? line.slice(strip) : "")).join("\n");
}

const workflowPath = path.join(repo, ".github/workflows/cloudflare-deploy.yml");
const workflow = fs.readFileSync(workflowPath, "utf8");
// 주석(# …)은 빼고 코드만 본다 — "예전에는 rsc[*] 로 넘겼다" 설명에 걸리지 않게
const workflowCode = workflow
  .split(/\r?\n/)
  .filter((line) => !line.trim().startsWith("#"))
  .join("\n");

// ── 정적 검사: 인자를 배열 그대로 넘긴다 ─────────────────────────
{
  assert.match(workflowCode, /warm\(\)\s*\{[^}]*local path="\$1"; shift/s, "warm 은 경로를 받고 나머지를 curl 인자로 넘긴다");
  assert.match(workflowCode, /curl [^\n]*--max-time 25 [^\n]*"\$@" [^\n]*"\$base\$path"/, "curl 에 \"$@\" 로 헤더 인자를 넘긴다");
  assert.doesNotMatch(workflowCode, /--max-time 25 \$\{2:-\}/, "따옴표 없이 ${2:-} 를 확장하지 않는다");
  assert.match(workflowCode, /warm "\$p\?_rsc=warm" "\$\{rsc\[@\]\}"/, "RSC 요청에 배열을 \"${rsc[@]}\" 로 넘긴다");
  assert.match(workflowCode, /warm "\/programs\/\$enc\?_rsc=warm" "\$\{rsc\[@\]\}"/, "공고 상세 RSC 에도 배열로 넘긴다");
  assert.doesNotMatch(workflowCode, /"\$\{rsc\[\*\]\}"/, "\"${rsc[*]}\" 로 한 문자열이 되지 않는다");
}

// ── 동적 검사: 견본 curl·jq 로 스텝을 실제로 돌린다 ──────────────
{
  const script = warmScript(workflow);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "biz-warm-"));
  const logFile = path.join(tmp, "curl.log");
  const stub = `
curl() {
  printf '%s\\n' '---' >> "$CURL_LOG"
  printf '%s\\n' "$@" >> "$CURL_LOG"
  case "$*" in
    *"/api/programs"*) printf '%s' "$API_JSON" ;;
    *) printf '%s' '200' ;;
  esac
}
sleep() { :; }
jq() {
  case "$*" in
    *"@uri"*) printf '%s' "$URI_VALUE" ;;
    *) printf '%s' "$ID_VALUE" ;;
  esac
}
${script}
`;
  const result = spawnSync("bash", ["-c", stub], {
    encoding: "utf8",
    env: {
      ...process.env,
      BASE_URL: BASE,
      CURL_LOG: logFile,
      API_JSON: JSON.stringify({ items: [{ id: ID }] }),
      URI_VALUE: ENC,
      ID_VALUE: ID,
    },
  });
  assert.equal(result.status, 0, `워밍 스텝이 bash 에서 정상 종료한다: ${result.stderr}`);
  const calls = fs
    .readFileSync(logFile, "utf8")
    .split("---\n")
    .filter(Boolean)
    .map((block) => block.replace(/\n$/, "").split("\n"));
  assert.ok(calls.length >= 17, `견본 공고 한 건까지 돌았는지 curl 호출이 충분하다(지금 ${calls.length})`);

  const warmCalls = [];
  for (const args of calls) {
    const last = args[args.length - 1];
    if (!last.startsWith(BASE)) {
      // API 호출 말고는 URL 이 아닌 인자가 curl 로 넘어가면 안 된다
      assert.fail(`curl 인자가 URL 로 끝나지 않는다: ${JSON.stringify(args)}`);
    }
    if (last.includes("/api/programs")) continue;
    warmCalls.push(args);
    assert.ok(!args.includes("1"), `'1' 이 curl 인자로 따로 넘어가지 않는다: ${JSON.stringify(args)}`);
    assert.ok(
      !args.includes("text/x-component"),
      `'text/x-component' 가 따로 넘어가지 않는다: ${JSON.stringify(args)}`
    );
    const headers = [];
    args.forEach((arg, i) => {
      if (arg === "-H") headers.push(args[i + 1]);
    });
    if (last.endsWith("?_rsc=warm")) {
      assert.deepEqual(headers, RSC_HEADERS, `RSC 요청에 프리페치 헤더 3개가 그대로 붙는다: ${last}`);
    } else {
      // 2026-12-20: HTML 요청에는 Accept: text/html 을 보장한다
      assert.deepEqual(headers, ["Accept: text/html"], `HTML 요청에 Accept: text/html 이 붙는다: ${last}`);
    }
  }

  const urls = warmCalls.map((args) => args[args.length - 1].slice(BASE.length));
  for (const p of ["/", "/programs", "/open", "/funds", "/compare", "/prepare/2026", "/about"]) {
    assert.ok(urls.includes(p), `${p} HTML 를 데운다`);
    assert.ok(urls.includes(`${p}?_rsc=warm`), `${p} RSC 를 데운다`);
  }
  for (const suffix of ["", "?_rsc=warm", "/download"]) {
    assert.ok(urls.includes(`/programs/${ENC}${suffix}`), `공고 상세(${suffix || "HTML"})를 데운다`);
  }
  assert.equal(urls.length, 7 * 2 + 3, "주요 화면 7곳 × (HTML+RSC) + 공고 1건 × 3요청");
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ── 2026-12-20: RSC 307 은 Location 을 한 번 따라가 캐시를 채우고 200 HIT 까지 확인한다 ──
{
  const script = warmScript(workflow);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "biz-warm-307-"));
  const logFile = path.join(tmp, "curl.log");
  const onceFile = path.join(tmp, "once");
  const stub = `
curl() {
  printf '%s\\n' '---' >> "$CURL_LOG"
  printf '%s\\n' "$@" >> "$CURL_LOG"
  case "$*" in
    *"/api/programs"*) printf '%s' "$API_JSON"; return ;;
  esac
  local prev="" arg hdr=""
  for arg in "$@"; do [ "$prev" = "-D" ] && hdr="$arg"; prev="$arg"; done
  local url=""
  for arg in "$@"; do url="$arg"; done
  if [ -n "$hdr" ] && [[ "$url" == *"?_rsc=warm" ]] && [ ! -f "$ONCE_FILE" ]; then
    : > "$ONCE_FILE"
    local path="\${url#"\${BASE_URL%/}"}"
    path="\${path%%\\?*}"
    printf 'HTTP/2 307\\r\\nlocation: %s?_rsc=TOKEN\\r\\n' "$path" > "$hdr"
    printf '%s' '307'
    return
  fi
  printf '%s' '200'
}
sleep() { :; }
jq() {
  case "$*" in
    *"@uri"*) printf '%s' "$URI_VALUE" ;;
    *) printf '%s' "$ID_VALUE" ;;
  esac
}
${script}
`;
  const result = spawnSync("bash", ["-c", stub], {
    encoding: "utf8",
    env: {
      ...process.env,
      BASE_URL: BASE,
      CURL_LOG: logFile,
      ONCE_FILE: onceFile,
      API_JSON: JSON.stringify({ items: [{ id: ID }] }),
      URI_VALUE: ENC,
      ID_VALUE: ID,
    },
  });
  assert.equal(result.status, 0, `307 추적 워밍이 bash 에서 정상 종료한다: ${result.stderr}`);
  const urls = fs
    .readFileSync(logFile, "utf8")
    .split("---\n")
    .filter(Boolean)
    .map((block) => block.replace(/\n$/, "").split("\n"))
    .map((args) => args[args.length - 1])
    .filter((url) => url.startsWith(BASE) && !url.includes("/api/programs"));
  const tokenIdx = urls.findIndex((url) => url.endsWith("?_rsc=TOKEN"));
  assert.ok(tokenIdx >= 0, "307 Location 을 한 번 따라간다");
  assert.equal(
    urls[tokenIdx + 1],
    urls[tokenIdx].replace("?_rsc=TOKEN", "?_rsc=warm"),
    "Location 뒤 원래 주소를 다시 불러 200 HIT 를 확인한다"
  );
  assert.match(result.stdout, /워밍 완료: 17\/17 200/, `307 이었던 요청도 200 으로 센다: ${result.stdout}`);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ── 2026-12-28: RSC 원 주소가 다시 307 이어도 성공으로 센다 ─────────────
// Next.js 는 `?_rsc=warm` 같은 RSC 프리페치 요청을 정식 해시 주소(?_rsc=TOKEN)로 307 돌려주는 것이 정상이라,
// Location 을 따라가 200 을 받은 뒤 원래 주소를 다시 불러도 307 이다. 예전 코드는 이 307 을 실패로 세어
// 배포마다 "91/104"·"99/104 200" 처럼 거짓 미달을 찍었다(실제 장애 아님).
{
  const script = warmScript(workflow);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "biz-warm-307-always-"));
  const logFile = path.join(tmp, "curl.log");
  const stub = `
curl() {
  printf '%s\\n' '---' >> "$CURL_LOG"
  printf '%s\\n' "$@" >> "$CURL_LOG"
  case "$*" in
    *"/api/programs"*) printf '%s' "$API_JSON"; return ;;
  esac
  local prev="" arg hdr="" url=""
  for arg in "$@"; do
    [ "$prev" = "-D" ] && hdr="$arg"
    prev="$arg"
    url="$arg"
  done
  if [[ "$url" == *"?_rsc=warm" ]]; then
    local path="\${url#"\${BASE_URL%/}"}"
    path="\${path%%\\?*}"
    [ -n "$hdr" ] && printf 'HTTP/2 307\\r\\nlocation: %s?_rsc=TOKEN\\r\\n' "$path" > "$hdr"
    printf '%s' '307'
    return
  fi
  printf '%s' '200'
}
sleep() { :; }
jq() {
  case "$*" in
    *"@uri"*) printf '%s' "$URI_VALUE" ;;
    *) printf '%s' "$ID_VALUE" ;;
  esac
}
${script}
`;
  const result = spawnSync("bash", ["-c", stub], {
    encoding: "utf8",
    env: {
      ...process.env,
      BASE_URL: BASE,
      CURL_LOG: logFile,
      API_JSON: JSON.stringify({ items: [{ id: ID }] }),
      URI_VALUE: ENC,
      ID_VALUE: ID,
    },
  });
  assert.equal(result.status, 0, `307 반복 워밍이 bash 에서 정상 종료한다: ${result.stderr}`);
  const urls = fs
    .readFileSync(logFile, "utf8")
    .split("---\n")
    .filter(Boolean)
    .map((block) => block.replace(/\n$/, "").split("\n"))
    .map((args) => args[args.length - 1])
    .filter((url) => url.startsWith(BASE) && !url.includes("/api/programs"));
  const rscPaths = [...new Set(urls.filter((url) => url.endsWith("?_rsc=warm")))];
  const token = urls.filter((url) => url.endsWith("?_rsc=TOKEN"));
  assert.equal(token.length, rscPaths.length, "RSC 경로마다 Location 을 한 번씩 따라간다");
  assert.match(
    result.stdout,
    /워밍 완료: 17\/17 200/,
    `Location 이 200 이면 원 주소가 다시 307 이어도 성공으로 센다: ${result.stdout}`
  );
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log("warm-1219.test 통과");
