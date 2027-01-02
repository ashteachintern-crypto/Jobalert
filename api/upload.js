import { handleUpload } from "@vercel/blob/client";
import { metric } from "@vercel/functions";

const MAX_RESUME_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/octet-stream",
  "text/plain",
  "image/jpeg",
  "image/png",
  "image/webp",
];
const RESUME_PATH_PATTERN = /^resumes\/[A-Za-z0-9._-]{1,180}$/;

export async function POST(request) {
  const startedAt = performance.now();
  try {
    const body = await request.json();
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!RESUME_PATH_PATTERN.test(pathname) || pathname.includes("..")) {
          throw new Error("Invalid resume file path");
        }
        return {
          allowedContentTypes: ALLOWED_TYPES,
          maximumSizeInBytes: MAX_RESUME_BYTES,
          addRandomSuffix: true,
          allowOverwrite: false,
        };
      },
    });
    metric("resumes.token", 1, { outcome: "success" });
    return Response.json(jsonResponse);
  } catch (error) {
    console.error("Failed to create upload token:", error);
    metric("resumes.token", 1, { outcome: "error" });
    return Response.json(
      { error: "Could not authorize file upload." },
      { status: 400 },
    );
  } finally {
    metric("resumes.duration_ms", performance.now() - startedAt, { method: "POST" });
  }
}
