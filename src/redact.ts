/** Mask secrets before anything is written to disk or printed. */

function luhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

const CODE_WORDS = /\b(otp|code|passcode|pin|verification|verify|one[- ]time|security)\b/i;

export function redact(text: string): string {
  let out = text
    .replace(/\bsk-[A-Za-z0-9_-]{16,}/g, "[key]")
    .replace(/\bAIza[0-9A-Za-z_-]{30,}/g, "[key]")
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,})/g, "[key]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{10,}/gi, "Bearer [token]");

  out = out.replace(/\b\d(?:[ -]?\d){12,18}\b/g, (m) => {
    const digits = m.replace(/\D/g, "");
    return digits.length >= 13 && digits.length <= 19 && luhn(digits) ? "[card]" : m;
  });

  return out
    .split("\n")
    .map((line) => (CODE_WORDS.test(line) ? line.replace(/\b\d{4,8}\b/g, "[code]") : line))
    .join("\n");
}
