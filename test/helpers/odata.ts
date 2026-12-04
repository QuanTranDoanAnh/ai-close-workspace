/** The HTTP status of a request, whether it resolves or is rejected with an error status. */
export async function httpStatus(request: Promise<{ status: number }>): Promise<number | undefined> {
  try {
    return (await request).status;
  } catch (error) {
    const failure = error as { status?: number; response?: { status?: number } };
    return failure.status ?? failure.response?.status;
  }
}

/** Sorted names of the EntitySet elements of an OData V4 $metadata document. */
export function entitySets(metadata: unknown): string[] {
  return [...String(metadata).matchAll(/<EntitySet\s+Name="([^"]+)"/g)].map((match) => match[1] ?? '').sort();
}

/** The rows of an OData collection response. */
export function valueOf<T = Record<string, unknown>>(data: unknown): T[] {
  const value = (data as { value?: unknown } | undefined)?.value;
  return Array.isArray(value) ? (value as T[]) : [];
}
