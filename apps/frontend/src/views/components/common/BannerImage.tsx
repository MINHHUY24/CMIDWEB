import { useState } from 'react'
import { getBannerImage, type BannerName } from '../../../models/assets/banner-images'
import { bannerPreviews } from '../../../models/assets/banner-previews'

interface BannerImageProps {
  name: BannerName
  alt?: string
  className?: string
  lazy?: boolean
}

export function BannerImage({ name, alt = '', className = '', lazy = false }: BannerImageProps) {
  const [loadedName, setLoadedName] = useState<BannerName | null>(null)
  const { src, srcSet, sizes, width, height } = getBannerImage(name)

  return (
    <span
      className={`banner-image ${className}`}
      style={{ backgroundImage: `url(data:image/webp;base64,${bannerPreviews[name]})` }}
    >
      <img
        className="banner-image__photo"
        data-loaded={loadedName === name}
        alt={alt}
        loading={lazy ? 'lazy' : 'eager'}
        fetchPriority={lazy ? 'low' : 'high'}
        decoding="async"
        sizes={sizes}
        srcSet={srcSet}
        src={src}
        width={width}
        height={height}
        onLoad={() => setLoadedName(name)}
        onError={() => setLoadedName(null)}
      />
    </span>
  )
}
