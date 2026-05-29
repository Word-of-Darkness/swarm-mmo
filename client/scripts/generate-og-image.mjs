import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const WIDTH = 1200;
const HEIGHT = 630;

const canvas = createCanvas(WIDTH, HEIGHT);
const ctx = canvas.getContext("2d");

// Dark background
ctx.fillStyle = "#08080f";
ctx.fillRect(0, 0, WIDTH, HEIGHT);

// Planet circle (centered)
const cx = WIDTH / 2;
const cy = HEIGHT / 2 - 20;
const radius = 120;

// Glow effect
ctx.shadowColor = "#00e5ff";
ctx.shadowBlur = 60;

// Fill
ctx.beginPath();
ctx.arc(cx, cy, radius, 0, Math.PI * 2);
ctx.fillStyle = "rgba(0,229,255,0.15)";
ctx.fill();

// Stroke
ctx.lineWidth = 6;
ctx.strokeStyle = "#00e5ff";
ctx.stroke();

// Reset shadow
ctx.shadowBlur = 0;

// Smaller orbiting circles to suggest the "swarm" theme
const orbitRadius = 180;
const numOrbiters = 8;
for (let i = 0; i < numOrbiters; i++) {
  const angle = (Math.PI * 2 * i) / numOrbiters;
  const ox = cx + Math.cos(angle) * orbitRadius;
  const oy = cy + Math.sin(angle) * orbitRadius;
  ctx.beginPath();
  ctx.arc(ox, oy, 8, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,229,255,0.4)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#00e5ff";
  ctx.stroke();
}

// Title text
ctx.textAlign = "center";
ctx.textBaseline = "middle";

ctx.font = "bold 72px sans-serif";
ctx.fillStyle = "#ffffff";
ctx.fillText("SWARM MMO", cx, cy - radius - 80);

// Tagline
ctx.font = "32px sans-serif";
ctx.fillStyle = "rgba(255,255,255,0.7)";
ctx.fillText("Free Online Space Strategy Game", cx, cy + radius + 80);

// Output
const outputPath = resolve(__dirname, "../public/og-image.png");
const buffer = canvas.toBuffer("image/png");
writeFileSync(outputPath, buffer);
console.log(`OG image generated: ${outputPath} (${buffer.length} bytes)`);
