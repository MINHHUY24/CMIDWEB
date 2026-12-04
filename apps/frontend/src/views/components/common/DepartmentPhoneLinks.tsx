import { companyDepartments, phoneHref } from "../../../models/company-contact";
import type { AppLanguage } from "../../../models/content/site-content";

export function DepartmentPhoneLinks({ language, primaryPhone }: {
  language: AppLanguage;
  primaryPhone: string;
}) {
  return (
    <ul className="department-phones">
      {companyDepartments.map(({ id, label, phones }) => {
        const numbers: readonly string[] = id === "sales" && primaryPhone ? [primaryPhone, ...phones] : phones;
        const links = new Map(numbers.map((phone) => [phoneHref(phone), phone] as const));

        return (
          <li key={id}>
            <span>{label[language]}</span>
            <div className="department-phones__links">
              {[...links].map(([href, phone]) => <a key={href} href={href}>{phone}</a>)}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
