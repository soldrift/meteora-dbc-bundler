/** Parse typical truthy/falsey env flags (1/true/yes vs 0/false/no/off). */
export function envBool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined || v === '') {
    return fallback;
  }
  return !/^(0|false|no|off)$/i.test(v.trim());
}
