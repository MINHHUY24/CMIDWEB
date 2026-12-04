import { useEffect, useState } from "react";
import { defaultAdminBrands, type BrandPartner } from "../../../models/brand-partners";
import { getBrandPartners } from "../../../services/brand-partners.service";

function getWebsite(value: string) {
  try {
    const url = new URL(value.trim().replace(/^www\./i, "https://$&"));
    if (["https:", "http:"].includes(url.protocol) && !url.hostname.endsWith(".example")) return url.href;
  } catch {
    // The brand name still displays when a website has not been configured.
  }
  return undefined;
}

function getLogo(value: string) {
  const source = value.trim();
  if (/^\/(?![/\\])/.test(source) || /^data:image\/[a-z0-9.+-]+;base64,/i.test(source)) return source;
  return getWebsite(source);
}

function PartnerItem({ brand, isCopy = false }: { brand: BrandPartner; isCopy?: boolean }) {
  const [failedLogo, setFailedLogo] = useState<string>();
  const website = getWebsite(brand.website);
  const logo = getLogo(brand.logo);
  const content = (
    <>
      {logo && logo !== failedLogo ? <img src={logo} alt="" loading="lazy" onError={() => setFailedLogo(logo)} /> : null}
      <strong>{brand.name}</strong>
    </>
  );

  return (
    <li>
      {website ? <a href={website} target="_blank" rel="noreferrer" tabIndex={isCopy ? -1 : undefined}>{content}</a> : <span>{content}</span>}
    </li>
  );
}

export function BrandPartners({ label, showHeading = false }: { label: string; showHeading?: boolean }) {
  const [partners, setPartners] = useState<BrandPartner[]>([]);

  useEffect(() => {
    let mounted = true;
    const load = () => {
      void getBrandPartners().then(({ brands }) => {
        if (mounted) setPartners(brands ?? defaultAdminBrands);
      }).catch(() => undefined);
    };
    const refreshVisible = () => { if (document.visibilityState === "visible") load(); };
    load();
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      mounted = false;
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, []);

  if (!partners.length) return null;

  return (
    <section className={showHeading ? "about-partners khung-noi-dung" : "brand-strip"} aria-label={label}>
      {showHeading ? <h2>{label}</h2> : null}
      <div className="partner-brands__viewport">
        <div className="partner-brands__track">
          <ul className="partner-brands">
            {partners.map((brand) => <PartnerItem key={brand.id} brand={brand} />)}
          </ul>
          <ul className="partner-brands" aria-hidden="true">
            {partners.map((brand) => <PartnerItem key={brand.id} brand={brand} isCopy />)}
          </ul>
        </div>
      </div>
    </section>
  );
}
