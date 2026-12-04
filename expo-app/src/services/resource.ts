import { Platform } from 'react-native';

import type { Entity, Paginated, PickedFile, Resource } from './types';

/** Merge a JSON:API-style resource's id into its attributes. */
export function flatten<A>(resource: Resource<A> | (A & { id: string | number })): Entity<A> {
  if (resource && typeof resource === 'object' && 'attributes' in resource) {
    return { ...(resource.attributes as A), id: String(resource.id) };
  }
  const plain = resource as A & { id: string | number };
  return { ...plain, id: String(plain.id) };
}

/** Normalise a paginated Laravel resource collection into flattened entities. */
export function flattenPage<A>(page: { data: Resource<A>[]; meta?: Paginated<unknown>['meta'] }): Paginated<Entity<A>> {
  const data = page.data.map((item) => flatten<A>(item));
  return {
    data,
    meta: page.meta ?? { current_page: 1, last_page: 1, per_page: data.length, total: data.length },
  };
}

/** Unwrap either an ApiResponses envelope ({data}) or a Resource ({data}). */
export function unwrap<T>(body: { data: T } | T): T {
  if (body && typeof body === 'object' && 'data' in (body as object)) {
    return (body as { data: T }).data;
  }
  return body as T;
}

/** Append a picked file to FormData in the format required by web or native. */
export async function appendFile(form: FormData, field: string, file: PickedFile) {
  if (Platform.OS === 'web') {
    const blob = file.file ?? (await (await fetch(file.uri)).blob());
    form.append(field, blob, file.name);
    return;
  }
  // React Native's FormData accepts { uri, name, type } objects for file parts.
  form.append(field, { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob);
}

/** Append nested JSON:API attributes as data[attributes][key] form fields. */
export function appendAttributes(form: FormData, attributes: Record<string, unknown>, type: string) {
  form.append('data[type]', type);
  Object.entries(attributes).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    form.append(`data[attributes][${key}]`, String(value));
  });
}
