// The icons from design/html.
const paths = {
  back: 'M14 4L7 11L14 18',
  next: 'M8 4L15 11L8 18',
  undo: 'M8 4L4 8L8 12M4 8H13A5 5 0 0 1 13 18H9',
  redo: 'M14 4L18 8L14 12M18 8H9A5 5 0 0 0 9 18H13',
  plus: 'M11 4V18M4 11H18',
  swap: 'M13 4L17 8H5M9 18L5 14H17',
  tick: 'M4 12L9 17L18 6',
  book: 'M11 6C9 4 6 4 3 4V17C6 17 9 17 11 19C13 17 16 17 19 17V4C16 4 13 4 11 6ZM11 6V19',
  bin: 'M4 6H18M8 6V3H14V6M6 6L7 19H15L16 6M9.5 10V15M12.5 10V15',
  eye: 'M2 11C5 6 8 5 11 5S17 6 20 11C17 16 14 17 11 17S5 16 2 11ZM11 9A2 2 0 1 0 11 13A2 2 0 1 0 11 9',
};

export function Icon({ name, size = 22 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 22 22"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
