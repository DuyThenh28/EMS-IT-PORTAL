import type { SizeGroup } from "@/lib/uniform-substitute";

/** <option> cho ô chọn size — có món cùng loại khác giới thì tách nhóm "cấp thay". */
export function SizeOptions({ groups, excludeId }: { groups: SizeGroup[]; excludeId?: string | null }) {
  const opts = (g: SizeGroup) =>
    g.sizes.filter((z) => z.id !== excludeId).map((z) => (
      <option key={z.id} value={z.id}>{g.substitute ? `${g.itemName} ${z.code}` : z.code}</option>
    ));
  if (groups.length <= 1) return <>{groups[0] ? opts(groups[0]) : null}</>;
  return (
    <>
      {groups.map((g) => (
        <optgroup key={g.itemId} label={g.substitute ? `Cấp thay bằng ${g.itemName}` : g.itemName}>
          {opts(g)}
        </optgroup>
      ))}
    </>
  );
}
