// lib/*.ts 를 node 에서 바로 불러 쓰는 도우미 — 테스트만을 위한 작은 트랜스파일러.
// (프로젝트에 이미 devDependency 로 있는 typescript 를 쓴다. 빌드 산출물에는 들어가지 않는다.)
const ts = require("typescript");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const cache = new Map();

function resolveSpecifier(spec, fromDir) {
  if (spec.startsWith("@/")) {
    return path.join(ROOT, spec.slice(2));
  }
  if (spec.startsWith(".")) {
    return path.resolve(fromDir, spec);
  }
  return null;
}

function loadFile(filePath) {
  const candidates = [filePath, `${filePath}.ts`, `${filePath}.json`, path.join(filePath, "index.ts")];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`모듈을 찾지 못했습니다: ${filePath}`);
}

function load(relPath) {
  const file = loadFile(path.isAbsolute(relPath) ? relPath : path.join(ROOT, "lib", relPath));
  if (cache.has(file)) return cache.get(file).exports;

  if (file.endsWith(".json")) {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    cache.set(file, { exports: value });
    return value;
  }

  const source = fs.readFileSync(file, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    fileName: file,
  });
  const module = { exports: {} };
  cache.set(file, module);
  const dir = path.dirname(file);
  const localRequire = (spec) => {
    const resolved = resolveSpecifier(spec, dir);
    if (resolved) {
      const target = resolved.endsWith(".json") ? resolved : path.relative(path.join(ROOT, "lib"), resolved);
      return load(target.replace(/\.ts$/, ""));
    }
    return require(spec);
  };
  new Function("exports", "require", "module", "__dirname", outputText)(module.exports, localRequire, module, dir);
  return module.exports;
}

module.exports = { load };
