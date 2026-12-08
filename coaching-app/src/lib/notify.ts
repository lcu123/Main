/** Email through Resend. Without RESEND_API_KEY and RESEND_FROM it sends nothing and says so. */
export type Emailer = (to: string, subject: string, text: string) => Promise<{ ok: boolean; error?: string }>;

export const resendEmail: Emailer = async (to, subject, text) => {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!key || !from) return { ok: false, error: "Email is not set up (RESEND_API_KEY, RESEND_FROM)." };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) return { ok: true };
    return { ok: false, error: `Resend answered ${res.status}` };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
};
