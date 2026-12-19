interface Props {
  name: string
  alt: string
  /** Size of the full file, so the browser can reserve the space. */
  width: number
  height: number
  className?: string
  sizes?: string
  eager?: boolean
  /** The one picture the page is waiting for. */
  first?: boolean
}

/** A cut-out illustration: WebP in two sizes, with PNG for old browsers. */
export function Picture({ name, alt, width, height, className, sizes = '50vw', eager = false, first = false }: Props) {
  const at = `illustrations/${name}`
  return (
    <picture className={className}>
      <source type="image/webp" srcSet={`${at}-s.webp ${Math.round(width / 2)}w, ${at}.webp ${width}w`} sizes={sizes} />
      <img
        src={`${at}.png`} alt={alt} width={width} height={height} draggable={false} decoding="async"
        loading={eager ? 'eager' : 'lazy'} fetchPriority={first ? 'high' : 'auto'}
      />
    </picture>
  )
}
