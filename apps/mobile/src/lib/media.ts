import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import type { MediaPurpose } from "@voiceap/shared";
import { API_BASE, uploadFile } from "./api";

/** Image links from the API are relative ("/v1/media/…") in development and absolute once there's a CDN. */
export function assetUrl(url: string): string {
  return url.startsWith("/") ? API_BASE.replace(/\/v1$/, "") + url : url;
}

/** A photo chosen on the phone, not uploaded yet. */
export interface LocalPhoto { uri: string; width: number; height: number }

const MAX_SIDE: Record<MediaPurpose, number> = { post: 1600, avatar: 800, banner: 1600 };

/** Open the photo library. Returns [] if the person cancels. */
export async function pickPhotos(opts: { limit?: number; square?: boolean } = {}): Promise<LocalPhoto[]> {
  const limit = opts.limit ?? 1;
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    orderedSelection: true,
    allowsEditing: opts.square ?? false,
    aspect: opts.square ? [1, 1] : undefined,
    exif: false,
    quality: 1, // shrunk once, below
  });
  if (res.canceled) return [];
  return res.assets.slice(0, limit).map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
}

/** Shrink on the phone first (saves data, and turns iPhone HEIC into JPEG), then upload. Returns the media id. */
export async function uploadPhoto(photo: LocalPhoto, purpose: MediaPurpose): Promise<string> {
  const max = MAX_SIDE[purpose];
  const context = ImageManipulator.manipulate(photo.uri);
  if (Math.max(photo.width, photo.height) > max) context.resize(photo.width >= photo.height ? { width: max } : { height: max });
  const image = await context.renderAsync();
  const { uri } = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.82 });
  const { data } = await uploadFile<{ data: { id: string } }>(`/media?purpose=${purpose}`, uri, "image/jpeg");
  return data.id;
}
