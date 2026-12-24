const swatches = import.meta.glob<string>('../../design/assets/swatch-*.webp', {
  eager: true,
  import: 'default',
  query: '?url',
});

/** The picture of a paint. */
export const swatch = (id: string) => swatches[`../../design/assets/swatch-${id}.webp`];
