import { CATEGORY_LABELS, type Category, type CategoryId } from "../categories";

interface CategoryPillProps {
  categories: Category[];
  primaryCategory: CategoryId | null;
}

export function CategoryPill({ categories, primaryCategory }: CategoryPillProps) {
  if (primaryCategory === null) return null;
  const label = categories.find(({ id }) => id === primaryCategory)?.label ?? CATEGORY_LABELS[primaryCategory];
  return <span className={`category-pill category-pill--${primaryCategory}`}>{label}</span>;
}
