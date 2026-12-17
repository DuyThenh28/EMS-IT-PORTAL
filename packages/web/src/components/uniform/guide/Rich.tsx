/** Chữ hướng dẫn: [Tên nút] → hình nút bấm; **chữ** → in đậm; xuống dòng "\n" (20/11/2026). Cú pháp ghi ở guide-content.ts. */
export function Rich({ text }: { text: string }) {
  if (text.includes("\n")) {
    return <>{text.split("\n").map((line, i) => <span key={i} className="block [&:not(:first-child)]:mt-1"><Rich text={line} /></span>)}</>;
  }
  return (
    <>
      {text.split(/(\[[^\]]+\]|\*\*[^*]+\*\*)/).map((part, i) => {
        if (part.startsWith("[") && part.endsWith("]")) {
          return (
            <span
              key={i}
              className="mx-0.5 inline-block rounded-md border border-border bg-app px-1.5 py-px text-[0.85em] font-medium text-main shadow-sm"
            >
              {part.slice(1, -1)}
            </span>
          );
        }
        if (part.startsWith("**") && part.endsWith("**")) return <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>;
        return part;
      })}
    </>
  );
}
