import { CalendarBlankIcon, CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const displayDate = (value: string) => value.split("-").reverse().join("/");

export function RequestDateRange({
  from,
  until,
  onChange,
}: {
  from: string;
  until: string;
  onChange: (from: string, until: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState("");
  const [month, setMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const startOffset = (month.getDay() + 6) % 7;
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const label = from && until ? `${displayDate(from)} – ${displayDate(until)}` : "Thời gian";

  function selectDate(value: string) {
    if (!draftFrom) {
      setDraftFrom(value);
    } else {
      onChange(value < draftFrom ? value : draftFrom, value < draftFrom ? draftFrom : value);
      setDraftFrom("");
      setOpen(false);
    }
  }

  return (
    <div className="request-date-range" ref={container}>
      <button ref={trigger} type="button" className="request-date-range__trigger" aria-expanded={open} aria-haspopup="dialog" onClick={() => {
        setDraftFrom("");
        if (!open && from) {
          const [year, monthNumber] = from.split("-").map(Number);
          setMonth(new Date(year, monthNumber - 1, 1));
        }
        setOpen(!open);
      }}>
        <span>{label}</span><CalendarBlankIcon size={20} aria-hidden="true" />
      </button>
      {open && (
        <div className="request-date-range__popover" role="dialog" aria-label="Chọn khoảng thời gian">
          <div className="request-date-range__header">
            <button type="button" aria-label="Tháng trước" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><CaretLeftIcon size={18} /></button>
            <strong>Tháng {month.getMonth() + 1}, {month.getFullYear()}</strong>
            <button type="button" aria-label="Tháng sau" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><CaretRightIcon size={18} /></button>
          </div>
          <p className="request-date-range__hint">{draftFrom ? "Chọn ngày kết thúc" : "Chọn ngày bắt đầu và ngày kết thúc"}</p>
          <div className="request-date-range__grid">
            {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((day) => <span key={day} className="request-date-range__weekday">{day}</span>)}
            {Array.from({ length: startOffset }, (_, index) => <span key={`empty-${index}`} />)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
              const value = dateKey(date);
              const selected = draftFrom ? value === draftFrom : value === from || value === until;
              const inRange = !draftFrom && !!from && !!until && value > from && value < until;
              return <button type="button" key={value} aria-label={`Ngày ${displayDate(value)}`} aria-pressed={selected} className={inRange ? "is-in-range" : undefined} onClick={() => selectDate(value)}>{index + 1}</button>;
            })}
          </div>
          <div className="request-date-range__footer">
            <span>{draftFrom ? `${displayDate(draftFrom)} – …` : from ? `${displayDate(from)} – ${displayDate(until)}` : "Chưa chọn ngày"}</span>
            <button type="button" disabled={!from && !draftFrom} onClick={() => { onChange("", ""); setDraftFrom(""); setOpen(false); }}>Xóa</button>
          </div>
        </div>
      )}
    </div>
  );
}
