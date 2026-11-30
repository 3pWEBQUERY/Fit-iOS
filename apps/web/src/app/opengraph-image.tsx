import { ImageResponse } from "next/og";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";

export const alt = `${APP_NAME} – ${APP_TAGLINE}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  const radius = 150;
  const circumference = 2 * Math.PI * radius;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "80px 90px",
          background:
            "radial-gradient(circle at 78% 45%, rgba(124,92,255,0.45), transparent 55%), radial-gradient(circle at 20% 20%, rgba(224,64,154,0.25), transparent 50%), #0b0a10",
          color: "#f4f3f8",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", maxWidth: 620 }}>
          <div style={{ fontSize: 44, fontWeight: 700, letterSpacing: -1 }}>{APP_NAME}</div>
          <div
            style={{
              marginTop: 28,
              fontSize: 68,
              fontWeight: 700,
              lineHeight: 1.05,
              letterSpacing: -2,
            }}
          >
            Essen, Training und Fortschritt.
          </div>
          <div style={{ marginTop: 28, fontSize: 30, color: "#b9b7c9" }}>
            Kalorien, Makros, Wasser und Workouts in einer iPhone-App.
          </div>
        </div>
        <svg width="380" height="380" viewBox="0 0 380 380">
          <defs>
            <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#7c5cff" />
              <stop offset="55%" stopColor="#e0409a" />
              <stop offset="100%" stopColor="#ff8a3d" />
            </linearGradient>
          </defs>
          <circle cx="190" cy="190" r={radius} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="38" />
          <circle
            cx="190"
            cy="190"
            r={radius}
            fill="none"
            stroke="url(#ring)"
            strokeWidth="38"
            strokeLinecap="round"
            strokeDasharray={`${circumference * 0.72} ${circumference}`}
            transform="rotate(-90 190 190)"
          />
        </svg>
      </div>
    ),
    size,
  );
}
