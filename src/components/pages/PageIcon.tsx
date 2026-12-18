import {
  Bookmark,
  Book,
  ChartNoAxesColumn,
  Clock,
  Compass,
  Flame,
  Folder,
  Grid2X2,
  Layers,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import { cleanPageIcon } from "../../lib/customPages";
const icons = {
  layers: Layers,
  clock: Clock,
  bookmark: Bookmark,
  flame: Flame,
  terminal: Terminal,
  book: Book,
  "bar-chart": ChartNoAxesColumn,
  sparkles: Sparkles,
  folder: Folder,
  zap: Zap,
  grid: Grid2X2,
  compass: Compass,
};
export function PageIcon({ icon }: { icon: string }) {
  const sanitized = cleanPageIcon(icon);
  if (sanitized.startsWith("<svg"))
    return (
      <span
        className="page-icon"
        aria-hidden
        dangerouslySetInnerHTML={{ __html: sanitized }}
      />
    );
  const Icon = icons[sanitized as keyof typeof icons] ?? Layers;
  return <Icon />;
}
