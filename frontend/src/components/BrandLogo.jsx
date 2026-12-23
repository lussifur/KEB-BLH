import { useLanguage } from '../i18n/useLanguage';

export default function BrandLogo({ lazy = false, width = 72, height = 72, ...props }) {
  const { language } = useLanguage();
  return (
    <img
      width={width}
      height={height}
      loading={lazy ? 'lazy' : undefined}
      decoding="async"
      {...props}
      src={language === 'kn' ? '/branding/emblem-seal.png' : '/branding/keb-seal-en.png'}
      alt=""
    />
  );
}
