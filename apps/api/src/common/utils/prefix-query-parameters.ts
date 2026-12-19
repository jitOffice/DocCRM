/**
 * Prefix TypeORM named parameters when embedding one query builder inside another.
 *
 * Rewrite SQL placeholders in a single pass. Repeated string replacements can
 * accidentally rewrite a newly generated name when one original parameter name
 * is a prefix of another (for example, "customer_scope..." and "health_customer").
 */
export function prefixQueryParameters(
  sql: string,
  parameters: Record<string, unknown>,
  prefix: string,
): { sql: string; params: Record<string, unknown> } {
  const params: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parameters)) {
    params[prefix + key] = value;
  }

  const remappedSql = sql.replace(
    /:(\.{3})?([A-Za-z0-9_]+)/g,
    (placeholder, spread: string | undefined, key: string) => {
      if (!Object.prototype.hasOwnProperty.call(parameters, key)) return placeholder;
      return ':' + (spread ?? '') + prefix + key;
    },
  );

  return { sql: remappedSql, params };
}
