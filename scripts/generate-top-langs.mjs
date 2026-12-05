#!/usr/bin/env node
/**
 * Generates img/top-langs.svg for the profile README.
 *
 * Zero dependencies: Node 22 built-in fetch only. Reads every public,
 * non-fork repository owned by GITHUB_USER, sums the bytes reported by the
 * GitHub languages API, and renders the top eight as a card. The token, when
 * present, is sent as a Bearer header and never logged.
 */
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const USER = process.env.GITHUB_USER?.trim() || "AmmarArief"
const TOKEN = process.env.GITHUB_TOKEN?.trim()
const API = "https://api.github.com"

// Matches the streak card beside it on the profile README: 495x195.
const WIDTH = 495
const HEIGHT = 195
const CARD_BG = "#0F1414"
const TITLE_COLOR = "#D5E1C9"
const TEXT_COLOR = "#93A79C"
const FALLBACK_COLOR = "#8b949e"
// Symmetric 25px margins: the bar runs from x=25 to x=470.
const BAR_X = 25
const BAR_Y = 50
const BAR_W = WIDTH - BAR_X * 2
const BAR_H = 8
const BAR_RX = 4

// GitHub Linguist colors. Unknown languages fall back to FALLBACK_COLOR.
const LANG_COLORS = {
  "1C Enterprise": "#814CCC",
  APL: "#5A8164",
  Astro: "#ff5a03",
  Blade: "#f7523f",
  C: "#555555",
  "C#": "#178600",
  "C++": "#f34b7d",
  Clojure: "#db5855",
  CMake: "#DA3434",
  CoffeeScript: "#244776",
  CSS: "#663399",
  Dart: "#00B4AB",
  Dockerfile: "#384d54",
  EJS: "#a91e50",
  Elixir: "#6e4a7e",
  Elm: "#60B5CC",
  Erlang: "#B83998",
  Fsharp: "#b845fc",
  Go: "#00ADD8",
  Groovy: "#4298b8",
  Handlebars: "#f7931e",
  Haskell: "#5e5086",
  HTML: "#e34c26",
  Java: "#b07219",
  JavaScript: "#f1e05a",
  JSON: "#8b949e",
  "Jupyter Notebook": "#DA5B0B",
  Kotlin: "#A97BFF",
  Less: "#1d365d",
  Lua: "#000080",
  Makefile: "#427819",
  MDX: "#fcb32c",
  "Objective-C": "#438eff",
  OCaml: "#ef7a08",
  PHP: "#4F5D95",
  PLpgSQL: "#e38c00",
  PowerShell: "#012456",
  Pug: "#a86454",
  Python: "#3572A5",
  R: "#198CE7",
  Ruby: "#701516",
  Rust: "#dea584",
  SCSS: "#c6538c",
  Shell: "#89e051",
  Solidity: "#AA6746",
  SQL: "#e38c00",
  Svelte: "#ff3e00",
  Swift: "#F05138",
  TypeScript: "#3178c6",
  Vue: "#41b883",
  Zig: "#ec915c",
}

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
}

function languageColor(name) {
  return LANG_COLORS[name] ?? FALLBACK_COLOR
}

const headers = {
  Accept: "application/vnd.github+json",
  "User-Agent": `${USER}-top-langs`,
  "X-GitHub-Api-Version": "2022-11-28",
}
if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`

async function getJson(path, attempts = 3) {
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const response = await fetch(`${API}${path}`, { headers })
    if (response.ok) return response.json()
    const body = await response.text().catch(() => "")
    lastError = new Error(
      `GitHub API ${path} failed with ${response.status}: ${body.slice(0, 200)}`
    )
    if (response.status !== 403 && response.status !== 429) break
    await new Promise((resolve) => setTimeout(resolve, attempt * 2000))
  }
  throw lastError
}

async function listOwnedRepos() {
  const repos = []
  for (let page = 1; page <= 10; page += 1) {
    const batch = await getJson(
      `/users/${encodeURIComponent(USER)}/repos?per_page=100&type=owner&page=${page}`
    )
    repos.push(...batch)
    if (batch.length < 100) break
  }
  return repos.filter((repo) => !repo.fork && !repo.private)
}

async function main() {
  const repos = await listOwnedRepos()
  const totals = new Map()
  let repoCount = 0
  let langRequests = 0

  for (const repo of repos) {
    try {
      const languages = await getJson(`/repos/${repo.full_name}/languages`)
      langRequests += 1
      repoCount += 1
      for (const [name, bytes] of Object.entries(languages)) {
        if (!Number.isFinite(bytes) || bytes <= 0) continue
        totals.set(name, (totals.get(name) ?? 0) + bytes)
      }
    } catch (error) {
      console.warn(`Skipping ${repo.full_name}: ${error.message}`)
    }
  }

  const grandTotal = [...totals.values()].reduce((sum, bytes) => sum + bytes, 0)
  if (grandTotal === 0) {
    throw new Error("No language bytes found for any repository")
  }

  const ranked = [...totals.entries()]
    .map(([name, bytes]) => ({
      name,
      bytes,
      percent: (bytes / grandTotal) * 100,
      color: languageColor(name),
    }))
    .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name))
    .slice(0, 8)

  const shownTotal = ranked.reduce((sum, entry) => sum + entry.bytes, 0)
  const gap = 2
  const usable = BAR_W - gap * Math.max(ranked.length - 1, 0)

  const segments = []
  let offset = 0
  ranked.forEach((entry) => {
    const share = entry.bytes / shownTotal
    const ideal = Math.max(share * usable, 1.5)
    // Clamp to what is left so rounding can never push the row past BAR_W.
    const width = Math.min(ideal, BAR_W - offset)
    if (width <= 0) return
    // Square segments: the clipPath supplies the only rounding, so the bar
    // reads as one continuous track instead of a row of pills.
    segments.push(
      `<rect x="${(BAR_X + offset).toFixed(2)}" y="${BAR_Y}" width="${width.toFixed(2)}" height="${BAR_H}" fill="${entry.color}"><title>${escapeXml(entry.name)} ${entry.percent.toFixed(1)}%</title></rect>`
    )
    offset += width + gap
  })

  // Two symmetric columns, each ending flush with the bar (right edge x=470).
  const columns = [
    { dot: 29, name: 41, percent: 232 },
    { dot: 263, name: 275, percent: 470 },
  ]
  const rows = [92, 116, 140, 164]

  const legend = ranked.map((entry, index) => {
    const column = columns[index % 2]
    const row = rows[Math.floor(index / 2)]
    const label =
      entry.name.length > 18 ? `${entry.name.slice(0, 17)}…` : entry.name
    return [
      `<circle cx="${column.dot}" cy="${row - 4}" r="4" fill="${entry.color}"/>`,
      `<text x="${column.name}" y="${row}" font-size="12" fill="${TITLE_COLOR}">${escapeXml(label)}</text>`,
      `<text x="${column.percent}" y="${row}" font-size="12" fill="${TEXT_COLOR}" text-anchor="end">${entry.percent.toFixed(1)}%</text>`,
    ].join("\n    ")
  })

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="card-title card-desc">
  <title id="card-title">Languages</title>
  <desc id="card-desc">Top languages by code bytes: ${escapeXml(
    ranked.map((entry) => `${entry.name} ${entry.percent.toFixed(1)}%`).join(", ")
  )}</desc>
  <rect x="0" y="0" width="${WIDTH}" height="${HEIGHT}" rx="6" fill="${CARD_BG}"/>
  <defs>
    <clipPath id="bar-clip">
      <rect x="${BAR_X}" y="${BAR_Y}" width="${BAR_W}" height="${BAR_H}" rx="${BAR_RX}"/>
    </clipPath>
  </defs>
  <text x="25" y="32" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="16" font-weight="700" fill="${TITLE_COLOR}">Languages</text>
  <g clip-path="url(#bar-clip)">
    ${segments.join("\n    ")}
  </g>
  <g font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif">
    ${legend.join("\n    ")}
  </g>
</svg>
`

  const root = join(dirname(fileURLToPath(import.meta.url)), "..")
  const output = join(root, "img", "top-langs.svg")
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, svg, "utf8")

  console.log(
    `Scanned ${repoCount}/${repos.length} repos (${langRequests} language requests). Wrote ${output}`
  )
  for (const entry of ranked) {
    console.log(`${entry.name}: ${entry.percent.toFixed(1)}% (${entry.bytes} bytes)`)
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
