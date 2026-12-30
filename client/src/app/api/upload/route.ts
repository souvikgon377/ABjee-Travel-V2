import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { authenticateRequest, AuthError } from "@/lib/server/auth";
import { checkRateLimit } from "@/lib/server/rateLimiter";
import { fail } from "@/lib/server/http";

export const runtime = "nodejs";

const MAX_IMAGE_OR_DOC_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB

const ALLOWED_EXTENSIONS = new Set([
  "jpg", "jpeg", "png", "webp", "gif", "avif",
  "mp4", "webm", "mov", "m4v",
  "mp3", "wav", "ogg", "m4a", "aac",
  "pdf", "doc", "docx", "xls", "xlsx", "txt",
]);

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/avif",
  "video/mp4", "video/webm", "video/quicktime", "video/x-m4v",
  "audio/webm", "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/ogg", "audio/mp4", "audio/x-m4a", "audio/aac",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
]);

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-m4v": "m4v",
  "audio/webm": "webm",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/plain": "txt",
};

function readServerEnv(...keys: string[]): string {
  for (const key of keys) {
    const value = process.env[key];
    if (value && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

function normalizeFolder(folderValue: unknown): string {
  const raw = typeof folderValue === "string" ? folderValue : "uploads";
  const segments = raw
    .split("/")
    .map((segment) => segment.trim().replace(/[^a-zA-Z0-9_-]/g, ""))
    .filter((segment) => segment && segment !== "." && segment !== "..");
  return segments.slice(0, 4).join("/") || "uploads";
}

function resolveSafeExtension(file: File): string | null {
  const mime = (file.type || "").toLowerCase().split(";")[0].trim();
  const rawExt = (file.name || "").includes(".")
    ? (file.name.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "")
    : "";

  if (mime && ALLOWED_MIME_TYPES.has(mime)) {
    if (rawExt && ALLOWED_EXTENSIONS.has(rawExt)) {
      return rawExt;
    }
    return MIME_TO_EXT[mime] || null;
  }

  return null;
}

function resolvePublicAssetBaseUrl(): string {
  const rawUrl = readServerEnv("R2_PUBLIC_URL", "NEXT_PUBLIC_R2_ASSET_BASE_URL");

  if (!rawUrl) {
    return "";
  }

  try {
    const parsedUrl = new URL(rawUrl);

    if (parsedUrl.hostname.endsWith("r2.cloudflarestorage.com")) {
      return "";
    }

    return parsedUrl.origin.replace(/\/+$/, "");
  } catch {
    return rawUrl.replace(/\/+$/, "");
  }
}

function sanitizeMetadataValue(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/[\r\n]/g, " ")
    .trim()
    .slice(0, 240);
}

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    const rate = await checkRateLimit(`upload:${user.firebaseUid || user.id}`, 30, 60);
    if (!rate.success) {
      return fail("Too many uploads. Please try again later.", 429, {
        error: "Too many uploads. Please try again later.",
      });
    }

    const r2AccountId = readServerEnv("R2_ACCOUNT_ID");
    const r2Endpoint = readServerEnv("R2_ENDPOINT") ||
      (r2AccountId ? `https://${r2AccountId}.r2.cloudflarestorage.com` : "");
    const r2AccessKeyId = readServerEnv("R2_ACCESS_KEY_ID");
    const r2SecretAccessKey = readServerEnv("R2_SECRET_ACCESS_KEY");
    const r2BucketName = readServerEnv("R2_BUCKET_NAME") || "abjee-travel-storage";
    const r2PublicUrl = resolvePublicAssetBaseUrl();

    if (!r2Endpoint || !r2AccessKeyId || !r2SecretAccessKey || !r2BucketName) {
      return fail("R2 is not configured on the server.", 500, {
        error: "R2 is not configured on the server.",
      });
    }

    if (!r2PublicUrl) {
      return fail("R2 public asset URL is not configured on the server.", 500, {
        error: "R2 public asset URL is not configured on the server.",
      });
    }

    const form = await req.formData();
    const file = form.get("file");
    const folder = normalizeFolder(form.get("folder"));

    if (!(file instanceof File)) {
      return fail("File is required", 400, { error: "File is required" });
    }

    if (file.size <= 0) {
      return fail("File cannot be empty", 400, { error: "File cannot be empty" });
    }

    const mime = (file.type || "").toLowerCase().split(";")[0].trim();
    const safeExt = resolveSafeExtension(file);
    if (!safeExt) {
      return fail("Unsupported or disallowed file type.", 400, {
        error: "Unsupported or disallowed file type.",
      });
    }

    const isVideo = mime.startsWith("video/");
    const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_OR_DOC_BYTES;
    if (file.size > maxBytes) {
      return fail(
        `File exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))}MB.`,
        413,
        { error: `File exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))}MB.` },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // Always generate a server-controlled unique key to prevent overwriting existing objects.
    const objectKey = `${folder}/${Date.now()}-${randomUUID()}.${safeExt}`;
    const isMedia = mime.startsWith("image/") || mime.startsWith("video/") || mime.startsWith("audio/");

    const r2Client = new S3Client({
      region: "auto",
      endpoint: r2Endpoint,
      credentials: {
        accessKeyId: r2AccessKeyId,
        secretAccessKey: r2SecretAccessKey,
      },
    });

    await r2Client.send(new PutObjectCommand({
      Bucket: r2BucketName,
      Key: objectKey,
      Body: buffer,
      ContentType: mime,
      CacheControl: "public, max-age=31536000, immutable",
      ...(isMedia ? {} : { ContentDisposition: "attachment" }),
      Metadata: {
        originalName: sanitizeMetadataValue(file.name || `upload.${safeExt}`) || `upload.${safeExt}`,
        uploadedBy: sanitizeMetadataValue(String(user.firebaseUid || user.id || "unknown")),
      },
    }));

    const publicUrl = `${r2PublicUrl}/${objectKey}`;
    const payload = {
      url: publicUrl,
      key: objectKey,
      bytes: buffer.byteLength,
      format: safeExt,
    };

    return NextResponse.json(
      { success: true, ...payload, data: payload },
      { status: 201 },
    );
  } catch (error: any) {
    if (error instanceof AuthError) {
      return fail(error.message, error.status, { error: error.message });
    }

    if (process.env.NODE_ENV === "development") {
      console.error("Upload error:", error);
    }

    const statusCode =
      typeof error?.$metadata?.httpStatusCode === "number"
        ? error.$metadata.httpStatusCode
        : 500;

    return fail("R2 upload failed", statusCode >= 400 ? statusCode : 500, {
      error: "R2 upload failed",
    });
  }
}
