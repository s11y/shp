import { Card, SelectField, TextArea } from "@shp/ui";
import type { FieldErrors } from "@shp/ui/flash";
import { z } from "zod";
import type { EditorBlock } from "./blocks";
import { BlockImagePicker, type ImageSlot } from "./image-picker";

// The cover while it is edited. It is there while the page has a photo; the photo's key stays with the server.
export const DraftCover = z.object({ text: z.string(), linkId: z.string().optional() });
export type DraftCover = z.infer<typeof DraftCover>;

const linksOf = (blocks: EditorBlock[]) => blocks.filter((block) => block.kind === "link");

// The cover as the server stores it, its image aside. A link that was deleted is no longer its button.
export const storedCover = ({ text, linkId }: DraftCover, blocks: EditorBlock[]) => ({
  text: text.trim() || undefined,
  linkId: linksOf(blocks).some(({ id }) => id === linkId) ? linkId : undefined,
});

export function CoverCard({
  cover,
  saved,
  blocks,
  slot,
  errors,
  onChange,
}: {
  cover: DraftCover | undefined;
  // What a removed photo comes back with.
  saved: DraftCover | undefined;
  blocks: EditorBlock[];
  slot: ImageSlot;
  errors: FieldErrors;
  onChange: (cover: DraftCover | undefined) => void;
}) {
  return (
    <Card id="h-cover" title="トップ写真">
      <BlockImagePicker
        id="cover.image"
        label="トップ写真"
        slot={slot}
        present={cover !== undefined}
        errors={errors["cover.image"]}
        onPresence={(present) => onChange(present ? (cover ?? saved ?? { text: "" }) : undefined)}
      />
      {cover ? (
        <>
          <TextArea name="cover.text" label="キャッチコピー" rows={2} value={cover.text} onChange={(e) => onChange({ ...cover, text: e.target.value })} errors={errors["cover.text"]} />
          <SelectField name="cover.linkId" label="写真に重ねるボタン" value={storedCover(cover, blocks).linkId ?? ""} onChange={(e) => onChange({ ...cover, linkId: e.target.value || undefined })}>
            <option value="">なし</option>
            {linksOf(blocks).map(({ id, label }) => (
              <option key={id} value={id}>
                {label || "（ラベル未入力）"}
              </option>
            ))}
          </SelectField>
        </>
      ) : null}
    </Card>
  );
}
