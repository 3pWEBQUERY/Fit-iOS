import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Darstellungen der App-Bildschirme für die Landing Page. Sie sind in Code
 * gezeichnet (kein Bildmaterial) und folgen dem Design der iOS-App: dunkle
 * Flächen, ein violetter Akzent und warme Verläufe für Fortschritt.
 */

const SURFACE = "bg-[#16151c]";
const MUTED = "text-[#a09fb0]";

export function PhoneFrame({
  children,
  label,
  className,
}: {
  children: ReactNode;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={cn(
        "relative w-[272px] shrink-0 rounded-[44px] border border-white/10 bg-[#0b0a10] p-2.5 shadow-2xl shadow-black/40 ring-1 ring-black/60",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="relative h-[540px] overflow-hidden rounded-[36px] bg-[#0b0a10] text-[#f4f3f8]"
      >
        <div className="absolute left-1/2 top-2 z-10 h-[22px] w-[84px] -translate-x-1/2 rounded-full bg-black" />
        <div className="flex h-full flex-col px-4 pb-3 pt-10 text-[11px] leading-tight">{children}</div>
      </div>
    </div>
  );
}

function TabBar({ active }: { active: number }) {
  const tabs = ["Heute", "Essen", "Training", "Fortschritt", "Community"];
  return (
    <div className="mt-auto flex items-end justify-between border-t border-white/5 pt-2">
      {tabs.map((tab, index) => (
        <div key={tab} className="flex w-[46px] flex-col items-center gap-1">
          <span
            className={cn(
              "size-[18px] rounded-md",
              index === active ? "bg-[#7c5cff]" : "bg-white/15",
            )}
          />
          <span className={cn("text-[8px]", index === active ? "text-white" : MUTED)}>{tab}</span>
        </div>
      ))}
    </div>
  );
}

function MacroBar({
  label,
  value,
  goal,
  color,
}: {
  label: string;
  value: number;
  goal: number;
  color: string;
}) {
  const percent = Math.min(100, Math.round((value / goal) * 100));
  return (
    <div>
      <div className="mb-1 flex justify-between">
        <span>{label}</span>
        <span className={MUTED}>
          {value} / {goal} g
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full" style={{ width: `${percent}%`, background: color }} />
      </div>
    </div>
  );
}

export function TodayScreen() {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const progress = 0.72;
  return (
    <>
      <p className={MUTED}>Sonntag, 29. November</p>
      <p className="mt-0.5 text-[19px] font-semibold tracking-tight">Heute</p>

      <div className={cn("mt-3 flex items-center gap-3 rounded-3xl p-3", SURFACE)}>
        <svg viewBox="0 0 128 128" className="size-[104px] shrink-0">
          <defs>
            <linearGradient id="ring-today" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#7c5cff" />
              <stop offset="55%" stopColor="#e0409a" />
              <stop offset="100%" stopColor="#ff8a3d" />
            </linearGradient>
          </defs>
          <circle cx="64" cy="64" r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="12" />
          <circle
            cx="64"
            cy="64"
            r={radius}
            fill="none"
            stroke="url(#ring-today)"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={`${circumference * progress} ${circumference}`}
            transform="rotate(-90 64 64)"
          />
          <text x="64" y="60" textAnchor="middle" fill="#fff" fontSize="22" fontWeight="600">
            1’512
          </text>
          <text x="64" y="78" textAnchor="middle" fill="#a09fb0" fontSize="10">
            von 2’100 kcal
          </text>
        </svg>
        <div className="space-y-2 whitespace-nowrap">
          <div>
            <p className={MUTED}>Übrig</p>
            <p className="text-[16px] font-semibold">588 kcal</p>
          </div>
          <div>
            <p className={MUTED}>Aktivkalorien</p>
            <p className="font-medium">412 kcal</p>
          </div>
        </div>
      </div>

      <div className={cn("mt-2.5 space-y-2.5 rounded-3xl p-3", SURFACE)}>
        <MacroBar label="Protein" value={96} goal={140} color="#7c5cff" />
        <MacroBar label="Kohlenhydrate" value={158} goal={230} color="#ff8a3d" />
        <MacroBar label="Fett" value={48} goal={70} color="#e0409a" />
      </div>

      <div className={cn("mt-2.5 rounded-3xl p-3", SURFACE)}>
        <div className="flex items-center justify-between">
          <div>
            <p className="font-medium">Wasser</p>
            <p className={cn("whitespace-nowrap", MUTED)}>1,5 von 2,5 l</p>
          </div>
          <div className="flex gap-1.5 whitespace-nowrap">
            <span className="rounded-full bg-white/10 px-2 py-1.5">+250 ml</span>
            <span className="rounded-full bg-[#6340e8] px-2 py-1.5 font-medium text-white">+500 ml</span>
          </div>
        </div>
        <div className="mt-2.5 flex gap-1">
          {Array.from({ length: 10 }, (_, index) => (
            <span
              key={index}
              className={cn("h-5 flex-1 rounded-md", index < 6 ? "bg-[#4aa8ff]" : "bg-white/10")}
            />
          ))}
        </div>
      </div>
      <TabBar active={0} />
    </>
  );
}

function FoodRow({ name, detail, kcal }: { name: string; detail: string; kcal: number }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <div>
        <p>{name}</p>
        <p className={cn("text-[9px]", MUTED)}>{detail}</p>
      </div>
      <p className="font-medium">{kcal}</p>
    </div>
  );
}

export function FoodScreen() {
  return (
    <>
      <p className="text-[19px] font-semibold tracking-tight">Essen</p>
      <div className="mt-2.5 flex gap-2">
        <div className={cn("flex-1 rounded-2xl px-3 py-2", SURFACE, MUTED)}>Lebensmittel suchen</div>
        <div className="grid size-[34px] place-items-center rounded-2xl bg-[#7c5cff]">
          <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="#fff" strokeWidth="1.8">
            <path d="M3 5v10M6 5v10M9 5v10M12 5v10M15 5v10M17 5v10" strokeLinecap="round" />
          </svg>
        </div>
      </div>

      <div className={cn("mt-2.5 rounded-3xl p-3", SURFACE)}>
        <div className="flex justify-between font-medium">
          <span>Frühstück</span>
          <span>429 kcal</span>
        </div>
        <div className="mt-1 divide-y divide-white/5">
          <FoodRow name="Haferflocken zart" detail="60 g · Migros" kcal={223} />
          <FoodRow name="Vollmilch" detail="200 g" kcal={128} />
          <FoodRow name="Heidelbeeren" detail="140 g" kcal={78} />
        </div>
      </div>

      <div className={cn("mt-2.5 rounded-3xl p-3", SURFACE)}>
        <div className="flex justify-between font-medium">
          <span>Mittagessen</span>
          <span>642 kcal</span>
        </div>
        <div className="mt-1 divide-y divide-white/5">
          <FoodRow name="Poulet-Brust" detail="180 g" kcal={189} />
          <FoodRow name="Basmatireis gekocht" detail="220 g" kcal={286} />
          <FoodRow name="Ofengemüse" detail="Rezept · 250 g" kcal={167} />
        </div>
      </div>

      <div className={cn("mt-2.5 flex items-center justify-between rounded-3xl p-3", SURFACE)}>
        <span className="font-medium">Abendessen</span>
        <span className="rounded-full bg-white/10 px-2.5 py-1">Hinzufügen</span>
      </div>
      <TabBar active={1} />
    </>
  );
}

function SetRow({
  index,
  weight,
  reps,
  done,
}: {
  index: number;
  weight: string;
  reps: number;
  done: boolean;
}) {
  return (
    <div className="flex items-center gap-2 py-1.5">
      <span className={cn("w-4", MUTED)}>{index}</span>
      <span className="flex-1">{weight} kg</span>
      <span className="w-12">{reps} Wdh.</span>
      <span
        className={cn(
          "grid size-[18px] place-items-center rounded-full text-[9px]",
          done ? "bg-[#3ccf8e] text-black" : "bg-white/10",
        )}
      >
        {done ? "✓" : ""}
      </span>
    </div>
  );
}

export function TrainingScreen() {
  return (
    <>
      <p className={MUTED}>Laufendes Workout · 34:12</p>
      <p className="mt-0.5 text-[19px] font-semibold tracking-tight">Oberkörper</p>

      <div className={cn("mt-3 rounded-3xl p-3", SURFACE)}>
        <div className="flex justify-between">
          <span className="font-medium">Bankdrücken</span>
          <span className={MUTED}>Brust</span>
        </div>
        <div className="mt-1 divide-y divide-white/5">
          <SetRow index={1} weight="60" reps={10} done />
          <SetRow index={2} weight="65" reps={8} done />
          <SetRow index={3} weight="65" reps={8} done={false} />
        </div>
      </div>

      <div className="mt-2.5 rounded-3xl bg-gradient-to-br from-[#7c5cff] via-[#b04be0] to-[#e0409a] p-3">
        <p className="text-[10px] text-white/80">Pause</p>
        <div className="mt-0.5 flex items-end justify-between">
          <p className="text-[26px] font-semibold tabular-nums leading-none">01:12</p>
          <span className="rounded-full bg-white/20 px-2.5 py-1">+30 s</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/25">
          <div className="h-full w-[60%] rounded-full bg-white" />
        </div>
      </div>

      <div className={cn("mt-2.5 rounded-3xl p-3", SURFACE)}>
        <div className="flex justify-between">
          <span className="font-medium">Latzug</span>
          <span className={MUTED}>Rücken</span>
        </div>
        <div className="mt-1 divide-y divide-white/5">
          <SetRow index={1} weight="55" reps={12} done={false} />
          <SetRow index={2} weight="55" reps={12} done={false} />
        </div>
      </div>
      <TabBar active={2} />
    </>
  );
}

export function ProgressScreen() {
  const points = [78.4, 78.1, 77.9, 78.0, 77.4, 77.1, 76.8, 76.9, 76.3, 75.9, 75.6, 75.2];
  const min = 75;
  const max = 78.6;
  const path = points
    .map((value, index) => {
      const x = (index / (points.length - 1)) * 220;
      const y = 80 - ((value - min) / (max - min)) * 70;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const bars = [62, 80, 48, 90, 70, 96, 40];
  return (
    <>
      <p className="text-[19px] font-semibold tracking-tight">Fortschritt</p>
      <div className="mt-2.5 flex gap-1 rounded-full bg-white/5 p-0.5">
        <span className="flex-1 rounded-full bg-white/15 py-1 text-center font-medium">Woche</span>
        <span className={cn("flex-1 py-1 text-center", MUTED)}>Monat</span>
      </div>

      <div className={cn("mt-2.5 rounded-3xl p-3", SURFACE)}>
        <div className="flex items-end justify-between">
          <div>
            <p className={MUTED}>Gewicht</p>
            <p className="text-[19px] font-semibold">75,2 kg</p>
          </div>
          <span className="rounded-full bg-[#3ccf8e]/15 px-2 py-1 text-[#3ccf8e]">−3,2 kg</span>
        </div>
        <svg viewBox="0 0 220 90" className="mt-2 h-[84px] w-full">
          <defs>
            <linearGradient id="weight-line" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#7c5cff" />
              <stop offset="100%" stopColor="#e0409a" />
            </linearGradient>
            <linearGradient id="weight-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7c5cff" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#7c5cff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${path} L220,90 L0,90 Z`} fill="url(#weight-fill)" />
          <path d={path} fill="none" stroke="url(#weight-line)" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      </div>

      <div className={cn("mt-2.5 rounded-3xl p-3", SURFACE)}>
        <div className="flex justify-between">
          <span className="font-medium">Kalorienbilanz</span>
          <span className={MUTED}>Ø −310 kcal</span>
        </div>
        <div className="mt-2 flex h-[58px] items-end gap-1.5">
          {bars.map((height, index) => (
            <span
              key={index}
              className="flex-1 rounded-md bg-gradient-to-t from-[#ff8a3d] to-[#e0409a]"
              style={{ height: `${height}%`, opacity: index === 5 ? 1 : 0.55 }}
            />
          ))}
        </div>
      </div>

      <div className={cn("mt-2.5 flex items-center justify-between rounded-3xl p-3", SURFACE)}>
        <div>
          <p className="font-medium">Tracking-Streak</p>
          <p className={MUTED}>Längste Serie: 31 Tage</p>
        </div>
        <p className="text-[19px] font-semibold">18 Tage</p>
      </div>
      <TabBar active={3} />
    </>
  );
}
