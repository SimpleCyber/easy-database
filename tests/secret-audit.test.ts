import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "..");

function buildForbiddenPatterns(): Array<{ label: string; regex: RegExp }> {
  // Construct patterns dynamically so this audit test never contains literal secrets.
  const googleApiKeyPrefix = ["AIza", "Sy"].join("");
  const ownerHandle = ["satyam", "yadav9uv"].join("");
  const firebaseProjectSlug = ["surbhi", "project", "4efcd"].join("-");
  const senderNumber = ["103277", "1173355"].join("");
  const measurementCode = ["G-E3CB", "QEM2EM"].join("");
  const privateKeyPemHeader = ["-----BEGIN ", "PRIVATE KEY-----"].join("");
  const cloudinaryUri = ["cloudinary", "://"].join("");

  return [
    { label: "Firebase/Google API key", regex: new RegExp(googleApiKeyPrefix) },
    { label: "Owner email handle", regex: new RegExp(ownerHandle, "i") },
    { label: "Owner Firebase project slug", regex: new RegExp(firebaseProjectSlug, "i") },
    { label: "Owner Firebase sender/app numeric ID", regex: new RegExp(senderNumber) },
    { label: "Owner Firebase measurement ID", regex: new RegExp(measurementCode) },
    { label: "PEM private key header", regex: new RegExp(privateKeyPemHeader) },
    { label: "Cloudinary connection URI", regex: new RegExp(cloudinaryUri, "i") },
  ];
}

function getTrackedFiles(): string[] {
  const output = execSync("git ls-files", {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function listAllSourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listAllSourceFiles(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

describe("Secret & environment isolation audit", () => {
  it("ignores .env* files in .gitignore while keeping !.env.example", () => {
    const gitignore = fs.readFileSync(path.join(REPO_ROOT, ".gitignore"), "utf8");
    const lines = gitignore.split(/\r?\n/).map((l) => l.trim());
    expect(lines).toContain(".env*");
    expect(lines).toContain("!.env.example");
  });

  it("does not track .env.local or any non-example .env file in git", () => {
    const tracked = getTrackedFiles();
    const envFiles = tracked.filter((file) => {
      const base = path.basename(file);
      return base.startsWith(".env") && base !== ".env.example";
    });
    expect(envFiles).toEqual([]);
  });

  it("documents all required variables in .env.example with placeholders only", () => {
    const exampleContent = fs.readFileSync(
      path.join(REPO_ROOT, ".env.example"),
      "utf8"
    );

    const requiredVars = [
      "ALLOWED_EMAIL",
      "SESSION_SECRET",
      "NEXT_PUBLIC_FIREBASE_API_KEY",
      "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
      "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
      "NEXT_PUBLIC_FIREBASE_APP_ID",
      "FIREBASE_PROJECT_ID",
      "FIREBASE_SERVICE_ACCOUNT_JSON",
      "FIREBASE_CLIENT_EMAIL",
      "FIREBASE_PRIVATE_KEY",
      "STORAGE_DRIVER",
      "CLOUDINARY_CLOUD_NAME",
      "CLOUDINARY_API_KEY",
      "CLOUDINARY_API_SECRET",
      "CLOUDINARY_UPLOAD_FOLDER",
    ];

    for (const varName of requiredVars) {
      expect(exampleContent).toContain(`${varName}=`);
    }

    for (const { label, regex } of buildForbiddenPatterns()) {
      expect(regex.test(exampleContent), `.env.example leaked ${label}`).toBe(
        false
      );
    }
  });

  it("contains zero hardcoded Firebase, Cloudinary, or owner secrets in tracked files or src/", () => {
    const tracked = getTrackedFiles().map((rel) => path.join(REPO_ROOT, rel));
    const srcFiles = listAllSourceFiles(path.join(REPO_ROOT, "src"));
    const candidateFiles = Array.from(new Set([...tracked, ...srcFiles]));
    const patterns = buildForbiddenPatterns();

    for (const absPath of candidateFiles) {
      if (!fs.existsSync(absPath)) continue;
      const stat = fs.statSync(absPath);
      if (!stat.isFile()) continue;

      const rel = path.relative(REPO_ROOT, absPath).replace(/\\/g, "/");
      if (rel === "tests/secret-audit.test.ts") continue;
      if (/\.(png|jpg|jpeg|webp|gif|ico|woff2?)$/i.test(rel)) continue;

      const content = fs.readFileSync(absPath, "utf8");
      for (const { label, regex } of patterns) {
        expect(
          regex.test(content),
          `Detected ${label} in ${rel}`
        ).toBe(false);
      }
    }
  });
});
