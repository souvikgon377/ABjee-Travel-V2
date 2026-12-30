import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, AuthError } from "@/lib/server/auth";
import { checkRateLimit } from "@/lib/server/rateLimiter";
import { adminDb } from "@/lib/server/firebaseAdminFirestore";
import { adminAuth } from "@/lib/server/firebaseAdminAuth";

export const runtime = "nodejs";

/**
 * POST /api/users/batch
 * Body: { ids: string[] }
 * Requires authentication. Returns non-sensitive public profile fields
 * (emails are only returned to admins/owners or for the caller's own record).
 */
export async function POST(req: NextRequest) {
  try {
    const currentUser = await authenticateRequest(req);
    const callerUid = String(currentUser.firebaseUid || currentUser.id || "");
    const isAdmin = currentUser.role === "admin" || currentUser.role === "owner";

    const rate = await checkRateLimit(`users:batch:${callerUid}`, 60, 60);
    if (!rate.success) {
      return NextResponse.json({ error: "Too many requests", users: {} }, { status: 429 });
    }

    const body = await req.json().catch(() => ({}));
    const rawIds: unknown[] = Array.isArray(body?.ids) ? body.ids.slice(0, 100) : [];
    const ids = Array.from(
      new Set(rawIds.map((id) => String(id || "").trim()).filter((id) => id && id.length <= 128)),
    );

    if (ids.length === 0) {
      return NextResponse.json({ users: {} });
    }

    const result: Record<string, Record<string, unknown>> = {};
    const missingFromFirestore: string[] = [];

    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 10) {
      chunks.push(ids.slice(i, i + 10));
    }

    await Promise.all(
      chunks.map(async (chunk) => {
        const refs = chunk.map((id) => adminDb.collection("users").doc(id));
        const docs = await adminDb.getAll(...refs);
        docs.forEach((doc, idx) => {
          if (doc.exists) {
            const data = doc.data()!;
            const email = typeof data.email === "string" ? data.email.trim() : "";
            const fallbackHandle = email.includes("@") ? email.split("@")[0] : "";
            const includeEmail = isAdmin || doc.id === callerUid || data.firebaseUid === callerUid;
            result[chunk[idx]] = {
              id: doc.id,
              displayName: data.displayName || fallbackHandle || "",
              firstName: data.firstName || "",
              lastName: data.lastName || "",
              username: data.username || fallbackHandle || "",
              ...(includeEmail ? { email } : {}),
              avatar: data.avatar || data.photoURL || data.profileImage || "",
            };
          } else {
            missingFromFirestore.push(chunk[idx]);
          }
        });
      }),
    );

    if (missingFromFirestore.length > 0) {
      await Promise.all(
        missingFromFirestore.map(async (uid) => {
          try {
            const authUser = await adminAuth.getUser(uid);
            const email = authUser.email || "";
            const fallbackHandle = email.includes("@") ? email.split("@")[0] : "";
            const includeEmail = isAdmin || uid === callerUid;
            result[uid] = {
              id: uid,
              displayName: authUser.displayName || fallbackHandle || "",
              firstName: "",
              lastName: "",
              username: fallbackHandle || "",
              ...(includeEmail ? { email } : {}),
              avatar: authUser.photoURL || "",
            };
          } catch {
            // User doesn't exist in Auth either — skip
          }
        }),
      );
    }

    return NextResponse.json({ users: result });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message, users: {} }, { status: error.status });
    }
    console.error("[API:users/batch] Error:", error);
    return NextResponse.json({ error: "Failed to fetch users", users: {} }, { status: 500 });
  }
}
