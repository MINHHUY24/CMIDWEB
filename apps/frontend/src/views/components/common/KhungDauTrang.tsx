/*
 * Vai trò: Khung hero/đầu trang tái sử dụng.
 */
import { ArrowRightIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import type { BannerName } from "../../../models/assets/banner-images";
import { BannerImage } from "./BannerImage";

interface KhungDauTrangProps {
  title: ReactNode;
  description: string;
  image: BannerName;
  imageAlt: string;
  actionLabel?: string;
  actionHref?: string;
  tone?: "sang" | "toi";
  showDivider?: boolean;
}

export function KhungDauTrang({
  title,
  description,
  image,
  imageAlt,
  actionLabel,
  actionHref,
  tone = "sang",
  showDivider = true,
}: KhungDauTrangProps) {
  return (
    <section className={`khung-dau-trang khung-dau-trang--${tone}`}>
      <div className="khung-dau-trang__noi-dung">
        <h1>{title}</h1>
        {showDivider ? <span className="khung-dau-trang__duong-ke" aria-hidden="true" /> : null}
        <p>{description}</p>
        {actionLabel && actionHref ? (
          <a className="button cmid-hero-action khung-dau-trang__button" href={actionHref}>
            {actionLabel}
            <ArrowRightIcon size={18} weight="bold" aria-hidden="true" />
          </a>
        ) : null}
      </div>
      <BannerImage className="khung-dau-trang__anh" name={image} alt={imageAlt} />
    </section>
  );
}
