type Props = {
  /** What was searched, as the person typed it. */
  query: string
  /** What else to try, for this search. */
  hint: string
}

/** A search that found nothing: says what was searched, and what to try instead. */
export default function SearchEmpty({ query, hint }: Props) {
  return (
    <div className="search-empty" role="status">
      <svg viewBox="0 0 64 64" width="52" height="52" fill="none" aria-hidden>
        <circle cx="28" cy="28" r="14" stroke="currentColor" strokeWidth="4.5" />
        <path d="M39 39 L52 52" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
      </svg>
      <strong>نتیجه‌ای برای «{query.trim()}» پیدا نشد</strong>
      <p>{hint}</p>
    </div>
  )
}
