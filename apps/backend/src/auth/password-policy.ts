/** Passwords for internal CMID accounts must include all three character groups. */
export const INTERNAL_PASSWORD_COMPLEXITY =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*[^A-Za-z0-9\s])[\s\S]+$/;

export function hasRequiredInternalPasswordComplexity(password: string) {
  return INTERNAL_PASSWORD_COMPLEXITY.test(password);
}
