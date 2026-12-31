import { createContext, useContext } from "react";
import type { ImageLayout, StoredImage } from "../../src/domain/section";
import { mediaPath } from "../storefront/media";

// Only the admin preview provides this: the files picked but not yet saved, by id.
export const PickedImageSrcs = createContext<Readonly<Record<string, string>>>({});

// The shape each image draws at. CSS sets the actual size and crops to it.
type ImageShape = ImageLayout | "slide" | "photo" | "cover";
const SIZES: Record<ImageShape, { width: number; height: number }> = {
  thumb: { width: 96, height: 96 },
  card: { width: 640, height: 360 },
  slide: { width: 640, height: 640 },
  photo: { width: 640, height: 960 },
  cover: { width: 960, height: 1200 },
};

export function BlockImg({
  id,
  image,
  shape = image.layout ?? "slide",
  className,
  // Empty is decorative: the text beside the image is the accessible name.
  alt = "",
  eager = false,
}: {
  id: string;
  image: StoredImage;
  shape?: ImageShape;
  className?: string;
  alt?: string;
  eager?: boolean;
}) {
  const picked = useContext(PickedImageSrcs)[id];
  return <img className={className} src={picked ?? mediaPath(image.key)} alt={alt} {...SIZES[shape]} loading={eager ? undefined : "lazy"} decoding="async" />;
}
