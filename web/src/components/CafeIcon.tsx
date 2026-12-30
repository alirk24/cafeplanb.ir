const paths = {
  heart: 'M12 21 3 12C-3 4 7 -1 12 6C17 -1 27 4 21 12Z',
  person: 'M16 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 21v-2a9 6 0 0 1 18 0v2z',
  flame: 'M12 2C13 9 4 9 4 15a8 8 0 0 0 16 0C20 8 16 5 12 2ZM12 12Q5 21 12 22Q19 21 12 12Z',
  cup: 'M3 8h14v6a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6z M17 9h2a3 3 0 0 1 0 6h-2M6 2v2m4-2v2m4-2v2',
  bag: 'M4 7h16l1 14H3L4 7Zm4 2V6a4 4 0 1 1 8 0v3',
  receipt: 'M5 2l3 2 4-2 4 2 3-2v20l-3-2-4 2-4-2-3 2zM9 9h6m-6 5h5',
  chair: 'M6 12V5a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v7M5 13h14a2 2 0 0 1 0 4H5a2 2 0 0 1 0-4Zm1 4-1 5m13-5 1 5',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M5 5l14 14M19 5 5 19',
  cold: 'M5 7h14l-2 14H7L5 7ZM4 7h16M12 7l3-5h4M7 12h10',
  shake: 'M5 11h14l-2 10H7L5 11ZM6 10q-2-3 2-4 0-5 5-3 5 2 4 4 3 1 1 4M14 6l5-4',
  cake: 'M3 13h18v7H3zM3 13l7-8q9 1 11 8M3 17h18M10 5V2',
  tea: 'M4 20Q1 2 21 3q1 19-17 17ZM3 21 15 9',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  arrow: 'M14 6l-6 6 6 6',
  done: 'M4 12l5 5L20 6',
  refresh: 'M20 10A8 8 0 1 0 19 16M20 4v6h-6',
  note: 'M3 3h18v14H9l-6 4zM7 8h10m-10 4h6',
  pos: 'M6 3h12v18H6zM9 6h6v5H9zM9 15h.5m5 0h.5m-6 3h.5m5 0h.5',
  card: 'M2 5h20v14H2zM2 10h20m-16 5h3',
  cash: 'M2 5h20v14H2zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM5 12h.5m13 0h.5',
}
export type CafeIconName = keyof typeof paths

export default function CafeIcon({ name }: { name: CafeIconName }) {
  return (
    <svg
      className="cafe-icon"
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  )
}
