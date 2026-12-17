import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import type {
  Json,
  TablesInsert,
  TablesUpdate,
} from "@/integrations/supabase/types";

import { DEFAULT_SETTINGS, type Settings } from "./scale";
import { type CharacterRarity } from "./rarity";

export type { CharacterRarity };
export type Status = "modeling" | "done";
export type CharacterType = "hero" | "enemy";
export type ReferenceCategory =
  "model_sheet" | "character" | "summon" | "weapon";

export interface CharacterReferenceImage {
  id: string;
  url: string;
  name?: string | null | undefined;
  category?: ReferenceCategory | undefined;
  created_at?: string | undefined;
}

export interface CharacterSummon {
  id: string;
  name: string;
  image_url: string | null;
  height_m: number | null;
  scale: number | null;
  model_sheet_url: string | null;
  model_sheet_name: string | null;
  model_sheet_type: string | null;
}

export interface Character {
  id: string;
  name: string;
  character_type?: CharacterType | undefined;
  rarity?: CharacterRarity | undefined;
  universe?: string | null | undefined;
  evo_enabled?: boolean | undefined;
  image_url: string | null;
  height_m: number | null;
  scale: number | null;
  anchored_ok: boolean;
  cancollide_ok: boolean;
  scale_ok: boolean;
  model_sheet_url: string | null;
  model_sheet_name: string | null;
  model_sheet_type: string | null;
  evo_image_url?: string | null | undefined;
  evo_model_sheet_url?: string | null | undefined;
  evo_model_sheet_name?: string | null | undefined;
  evo_model_sheet_type?: string | null | undefined;
  evo_reference_images?: CharacterReferenceImage[] | undefined;
  evo_input_materials?: string | null | undefined;
  evo_part_hints?: string | null | undefined;
  classes?: string[] | undefined;
  reference_images?: CharacterReferenceImage[] | undefined;
  has_summon?: boolean | undefined;
  summons?: CharacterSummon[] | undefined;
  summon_name?: string | null | undefined;
  summon_image_url?: string | null | undefined;
  summon_height_m?: number | null | undefined;
  summon_scale?: number | null | undefined;
  summon_model_sheet_url?: string | null | undefined;
  summon_model_sheet_name?: string | null | undefined;
  summon_model_sheet_type?: string | null | undefined;
  status: Status;
  completed_at: string | null;
  created_at: string;
}

const LEGACY_KEY = "r6sm.characters";
const SK = "r6sm.settings";
const BUCKET = "characters";
const TEN_YEARS = 60 * 60 * 24 * 365 * 10;

const listeners = new Set<() => void>();
let chars: Character[] = [];
let loaded = false;
let started = false;
let settingsCache: Settings | null = null;

function emit() {
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

function normalize(r: Record<string, unknown>): Character {
  let summons: CharacterSummon[] = [];
  if (Array.isArray(r["summons"])) {
    summons = (r["summons"] as Record<string, unknown>[]).map((s, idx) => ({
      id: String(s["id"] || `summon-${idx}`),
      name: String(s["name"] || `Invocação ${idx + 1}`),
      image_url: (s["image_url"] as string) ?? null,
      height_m: s["height_m"] == null ? null : Number(s["height_m"]),
      scale: s["scale"] == null ? null : Number(s["scale"]),
      model_sheet_url: (s["model_sheet_url"] as string) ?? null,
      model_sheet_name: (s["model_sheet_name"] as string) ?? null,
      model_sheet_type: (s["model_sheet_type"] as string) ?? null,
    }));
  }

  if (
    summons.length === 0 &&
    Boolean(r["has_summon"]) &&
    (r["summon_name"] ||
      r["summon_image_url"] ||
      r["summon_height_m"] ||
      r["summon_model_sheet_url"])
  ) {
    summons = [
      {
        id: "legacy-1",
        name: (r["summon_name"] as string) || "Invocação 1",
        image_url: (r["summon_image_url"] as string) ?? null,
        height_m:
          r["summon_height_m"] == null ? null : Number(r["summon_height_m"]),
        scale: r["summon_scale"] == null ? null : Number(r["summon_scale"]),
        model_sheet_url: (r["summon_model_sheet_url"] as string) ?? null,
        model_sheet_name: (r["summon_model_sheet_name"] as string) ?? null,
        model_sheet_type: (r["summon_model_sheet_type"] as string) ?? null,
      },
    ];
  }

  const normalizeReferenceImages = (
    value: unknown,
  ): CharacterReferenceImage[] =>
    Array.isArray(value)
      ? (value as Record<string, unknown>[])
          .map((img, idx) => ({
            id: String(img["id"] || `ref-${idx}`),
            url: String(img["url"] || ""),
            name: img["name"] ? String(img["name"]) : null,
            category: (img["category"] as ReferenceCategory) || "character",
            created_at: img["created_at"]
              ? String(img["created_at"])
              : undefined,
          }))
          .filter((img) => Boolean(img.url))
      : [];

  const reference_images = normalizeReferenceImages(r["reference_images"]);
  const evo_reference_images = normalizeReferenceImages(
    r["evo_reference_images"],
  );

  let classes: string[] = [];
  if (Array.isArray(r["classes"])) {
    classes = (r["classes"] as unknown[]).map(String).filter(Boolean);
  }

  const rawType = String(r["character_type"] || "").toLowerCase();
  const character_type: CharacterType =
    rawType === "enemy" || rawType === "inimigo" ? "enemy" : "hero";

  return {
    ...(r as unknown as Character),
    character_type,
    universe: (r["universe"] as string) ?? null,
    rarity: (r["rarity"] as CharacterRarity) || "raro",
    evo_enabled: Boolean(r["evo_enabled"]),
    height_m: r["height_m"] == null ? null : Number(r["height_m"]),
    scale: r["scale"] == null ? null : Number(r["scale"]),
    classes,
    reference_images,
    evo_image_url: (r["evo_image_url"] as string) ?? null,
    evo_model_sheet_url: (r["evo_model_sheet_url"] as string) ?? null,
    evo_model_sheet_name: (r["evo_model_sheet_name"] as string) ?? null,
    evo_model_sheet_type: (r["evo_model_sheet_type"] as string) ?? null,
    evo_reference_images,
    evo_input_materials: (r["evo_input_materials"] as string) ?? null,
    evo_part_hints: (r["evo_part_hints"] as string) ?? null,
    has_summon: Boolean(r["has_summon"]),
    summons,
    summon_name: (r["summon_name"] as string) ?? summons[0]?.name ?? null,
    summon_image_url:
      (r["summon_image_url"] as string) ?? summons[0]?.image_url ?? null,
    summon_height_m:
      r["summon_height_m"] == null
        ? (summons[0]?.height_m ?? null)
        : Number(r["summon_height_m"]),
    summon_scale:
      r["summon_scale"] == null
        ? (summons[0]?.scale ?? null)
        : Number(r["summon_scale"]),
    summon_model_sheet_url:
      (r["summon_model_sheet_url"] as string) ??
      summons[0]?.model_sheet_url ??
      null,
    summon_model_sheet_name:
      (r["summon_model_sheet_name"] as string) ??
      summons[0]?.model_sheet_name ??
      null,
    summon_model_sheet_type:
      (r["summon_model_sheet_type"] as string) ??
      summons[0]?.model_sheet_type ??
      null,
    status: r["status"] === "done" ? "done" : "modeling",
  };
}

async function refresh() {
  const { data, error } = await supabase
    .from("characters")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) {
    console.error(error);
    return;
  }
  chars = (data ?? []).map((r) => normalize(r as Record<string, unknown>));
  loaded = true;
  emit();
}

/** Envia personagens que estavam salvos só neste navegador para o banco compartilhado. */
async function migrateLegacy() {
  const raw = localStorage.getItem(LEGACY_KEY);
  if (!raw) return;
  try {
    const list = JSON.parse(raw) as Character[];
    for (const c of list) await saveCharacter(c);
    localStorage.removeItem(LEGACY_KEY);
  } catch (e) {
    console.error("Falha ao migrar dados locais", e);
  }
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  migrateLegacy().then(refresh);
  supabase
    .channel(`characters-${Math.random().toString(36).slice(2)}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "characters" },
      () => refresh(),
    )
    .subscribe();
}

export function useCharacters() {
  useEffect(start, []);
  return useSyncExternalStore(
    subscribe,
    () => chars,
    () => chars,
  );
}
export function useCharactersLoaded() {
  useEffect(start, []);
  return useSyncExternalStore(
    subscribe,
    () => loaded,
    () => false,
  );
}
export function useCharacter(id: string) {
  return useCharacters().find((c) => c.id === id);
}

async function uploadIfDataUrl(
  url: string | null,
  id: string,
  kind: string,
): Promise<string | null> {
  if (!url || !url.startsWith("data:")) return url;
  const blob = await (await fetch(url)).blob();
  const ext =
    blob.type === "application/pdf" ? "pdf" : blob.type.split("/")[1] || "bin";
  const path = `${id}/${kind}-${Date.now()}.${ext}`;
  const up = await supabase.storage
    .from(BUCKET)
    .upload(path, blob, { contentType: blob.type, upsert: true });
  if (up.error) throw new Error("Falha ao enviar arquivo: " + up.error.message);
  const signed = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(path, TEN_YEARS);
  if (signed.error) throw new Error(signed.error.message);
  return signed.data.signedUrl;
}

export async function saveCharacter(c: Character) {
  const processedSummons: CharacterSummon[] = await Promise.all(
    (c.summons ?? []).map(async (s, idx) => {
      const summonId = s.id || crypto.randomUUID();
      return {
        ...s,
        id: summonId,
        name: s.name.trim() || `Invocação ${idx + 1}`,
        image_url: await uploadIfDataUrl(
          s.image_url,
          c.id,
          `summon-${summonId}-image`,
        ),
        model_sheet_url: await uploadIfDataUrl(
          s.model_sheet_url,
          c.id,
          `summon-${summonId}-sheet`,
        ),
      };
    }),
  );

  const processedRefImages: CharacterReferenceImage[] = await Promise.all(
    (c.reference_images ?? []).map(async (ref, idx) => {
      const refId = ref.id || crypto.randomUUID();
      const uploadedUrl = await uploadIfDataUrl(ref.url, c.id, `ref-${refId}`);
      return {
        id: refId,
        url: uploadedUrl || ref.url,
        name: ref.name ?? null,
        category: ref.category || "character",
        created_at: ref.created_at ?? new Date().toISOString(),
      };
    }),
  );

  const processedEvoRefImages: CharacterReferenceImage[] = await Promise.all(
    (c.evo_reference_images ?? []).map(async (ref, idx) => {
      const refId = ref.id || crypto.randomUUID();
      const uploadedUrl = await uploadIfDataUrl(
        ref.url,
        c.id,
        `evo-ref-${refId}`,
      );
      return {
        id: refId,
        url: uploadedUrl || ref.url,
        name: ref.name ?? null,
        category: ref.category || "character",
        created_at: ref.created_at ?? new Date().toISOString(),
      };
    }),
  );

  const firstSummon = processedSummons[0] ?? null;

  const row: TablesInsert<"characters"> = {
    id: c.id,
    name: c.name,
    character_type: c.character_type ?? "hero",
    universe: c.universe ?? null,
    rarity: c.rarity ?? "raro",
    classes: c.classes ?? [],
    evo_enabled: Boolean(c.evo_enabled),
    height_m: c.height_m,
    scale: c.scale,
    anchored_ok: c.anchored_ok,
    cancollide_ok: c.cancollide_ok,
    scale_ok: c.scale_ok,
    image_url: await uploadIfDataUrl(c.image_url, c.id, "image"),
    model_sheet_url: await uploadIfDataUrl(c.model_sheet_url, c.id, "sheet"),
    model_sheet_name: c.model_sheet_name,
    model_sheet_type: c.model_sheet_type,
    reference_images: processedRefImages as unknown as Json,
    evo_image_url: await uploadIfDataUrl(
      c.evo_image_url ?? null,
      c.id,
      "evo-image",
    ),
    evo_model_sheet_url: await uploadIfDataUrl(
      c.evo_model_sheet_url ?? null,
      c.id,
      "evo-sheet",
    ),
    evo_model_sheet_name: c.evo_model_sheet_name ?? null,
    evo_model_sheet_type: c.evo_model_sheet_type ?? null,
    evo_reference_images: processedEvoRefImages as unknown as Json,
    evo_input_materials: c.evo_input_materials ?? null,
    evo_part_hints: c.evo_part_hints ?? null,
    has_summon: Boolean(c.has_summon),
    summons: processedSummons as unknown as Json,
    summon_name: firstSummon?.name ?? null,
    summon_image_url: firstSummon?.image_url ?? null,
    summon_height_m: firstSummon?.height_m ?? null,
    summon_scale: firstSummon?.scale ?? null,
    summon_model_sheet_url: firstSummon?.model_sheet_url ?? null,
    summon_model_sheet_name: firstSummon?.model_sheet_name ?? null,
    summon_model_sheet_type: firstSummon?.model_sheet_type ?? null,
    status: c.status,
    completed_at: c.completed_at,
    created_at: c.created_at,
  };
  const { error } = await supabase.from("characters").upsert(row);
  if (error) throw new Error("Erro ao salvar: " + error.message);
  await refresh();
}

export async function addCharacterReferenceImages(
  characterId: string,
  newImages: {
    url: string;
    name?: string | null;
    category?: ReferenceCategory;
  }[],
  form: "unevo" | "evo" = "unevo",
) {
  const current = chars.find((x) => x.id === characterId);
  if (!current) throw new Error("Personagem não encontrado.");

  const uploadedList: CharacterReferenceImage[] = await Promise.all(
    newImages.map(async (item) => {
      const id = crypto.randomUUID();
      const uploadedUrl = await uploadIfDataUrl(
        item.url,
        characterId,
        `${form === "evo" ? "evo-" : ""}ref-${id}`,
      );
      return {
        id,
        url: uploadedUrl || item.url,
        name: item.name ?? null,
        category: item.category ?? "character",
        created_at: new Date().toISOString(),
      };
    }),
  );

  const updatedImages = [
    ...(form === "evo"
      ? (current.evo_reference_images ?? [])
      : (current.reference_images ?? [])),
    ...uploadedList,
  ];
  await updateCharacter(
    characterId,
    form === "evo"
      ? { evo_reference_images: updatedImages }
      : { reference_images: updatedImages },
  );
  return updatedImages;
}

export async function deleteCharacterReferenceImage(
  characterId: string,
  imageId: string,
  form: "unevo" | "evo" = "unevo",
) {
  const current = chars.find((x) => x.id === characterId);
  if (!current) throw new Error("Personagem não encontrado.");
  const currentImages =
    form === "evo"
      ? (current.evo_reference_images ?? [])
      : (current.reference_images ?? []);
  const updatedImages = currentImages.filter((img) => img.id !== imageId);
  await updateCharacter(
    characterId,
    form === "evo"
      ? { evo_reference_images: updatedImages }
      : { reference_images: updatedImages },
  );
  return updatedImages;
}

export async function uploadCharacterAsset(
  dataUrl: string | null,
  characterId: string,
  kind: string,
) {
  return uploadIfDataUrl(dataUrl, characterId, kind);
}

export async function updateCharacter(id: string, patch: Partial<Character>) {
  chars = chars.map((x) => (x.id === id ? { ...x, ...patch } : x));
  emit();
  const dbPatch: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(patch)) {
    if (val !== undefined) {
      if (
        key === "reference_images" ||
        key === "evo_reference_images" ||
        key === "summons"
      ) {
        dbPatch[key] = val as unknown as Json;
      } else if (key === "evo_enabled") {
        dbPatch[key] = Boolean(val);
      } else {
        dbPatch[key] = val;
      }
    }
  }
  const { error } = await supabase
    .from("characters")
    .update(dbPatch as TablesUpdate<"characters">)
    .eq("id", id);
  if (error) {
    console.error(error);
    await refresh();
    throw new Error("Erro ao atualizar: " + error.message);
  }
}

export async function deleteCharacter(id: string) {
  chars = chars.filter((x) => x.id !== id);
  emit();
  await supabase.from("characters").delete().eq("id", id);
  const { data } = await supabase.storage.from(BUCKET).list(id);
  if (data?.length)
    await supabase.storage
      .from(BUCKET)
      .remove(data.map((f) => `${id}/${f.name}`));
}

function readSettings(): Settings {
  if (settingsCache) return settingsCache;
  try {
    settingsCache = {
      ...DEFAULT_SETTINGS,
      ...JSON.parse(localStorage.getItem(SK) || "{}"),
    };
  } catch {
    settingsCache = DEFAULT_SETTINGS;
  }
  return settingsCache!;
}
export function useSettings() {
  return useSyncExternalStore(subscribe, readSettings, () => DEFAULT_SETTINGS);
}
export function saveSettings(s: Settings) {
  settingsCache = s;
  localStorage.setItem(SK, JSON.stringify(s));
  emit();
}

export function fileToDataUrl(f: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = rej;
    r.readAsDataURL(f);
  });
}

export function pendingCount(c: Character) {
  return [c.scale_ok, c.anchored_ok, c.cancollide_ok].filter((v) => !v).length;
}
