import { apiFetch } from "./api";

export type StationOption = {
  _id: string;
  code: string;
  name: string;
  city?: string;
};

export async function fetchAllActiveStations(): Promise<StationOption[]> {
  const first = await apiFetch<{
    data: StationOption[];
    meta?: { page: number; totalPages: number };
  }>("/stations?page=1&limit=100&isActive=true");

  const all = [...first.data];
  const totalPages = first.meta?.totalPages ?? 1;
  if (totalPages > 1) {
    const rest = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, i) =>
        apiFetch<{ data: StationOption[] }>(`/stations?page=${i + 2}&limit=100&isActive=true`),
      ),
    );
    for (const pageRes of rest) {
      all.push(...pageRes.data);
    }
  }

  return all.sort((a, b) => a.name.localeCompare(b.name));
}

export function formatStationOption(station: StationOption): string {
  return station.city && station.city.toLowerCase() !== station.name.toLowerCase()
    ? `${station.name} (${station.city}) — ${station.code}`
    : `${station.name} — ${station.code}`;
}
