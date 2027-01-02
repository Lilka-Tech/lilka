//! Geometric stroke classification, smart keyframe selection (marks + clicks + spoken cues +
//! scene transitions), auto-crop, vector ink/badge stamping, and contact-sheet PNG rendering.
//! Adapted from anomalyco/hex `crates/capture/src/{sketch,keyframes,autocrop,render}.rs`
//! (MIT License, Copyright (c) 2026 Christopher Langton).

use serde::{Deserialize, Serialize};
use std::f32::consts::PI;
use std::fs::File;
use std::io::BufReader;
use std::path::Path;

const MARK_GAP_MS: u64 = 1_600;
const MAX_MARK_STROKES: usize = 6;
const THUMB_W: usize = 64;
const THUMB_H: usize = 36;
const THUMB_PIXELS: usize = THUMB_W * THUMB_H;
const SAME_SCREEN_DIFF: f32 = 0.05;
const CUE_NOVELTY: f32 = 0.03;
const GROUP_MS: u64 = 20_000;
const GROUP_STROKES: usize = 12;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StrokeInput {
    pub t0: u64,
    pub t1: u64,
    pub fw: u32,
    pub fh: u32,
    /// Normalized [x, y] pairs in [0.0, 1.0].
    pub points: Vec<[f32; 2]>,
    #[serde(default)]
    pub laser: bool,
    pub pin: Option<u32>,
    pub on: Option<String>,
    pub color: Option<[u8; 4]>,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MarkShape {
    Circle,
    Arrow,
    Underline,
    Line,
    Tap,
    Pin,
    Flag,
    Mark,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClassifiedMark {
    pub id: String,
    pub t0: u64,
    pub t1: u64,
    pub box_norm: [f32; 4],
    pub shape: MarkShape,
    pub strokes: Vec<usize>,
    pub on: Option<String>,
    pub pin: Option<u32>,
    pub description: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CandidateFrameInput {
    pub t_ms: u64,
    pub path: String,
    #[serde(default)]
    pub reason_hint: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WordTimingInput {
    pub t0: u64,
    pub t1: u64,
    pub text: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClickEventInput {
    pub t_ms: u64,
    pub x_norm: f32,
    pub y_norm: f32,
    pub label: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessVisualsRequest {
    pub output_dir: String,
    pub duration_ms: u64,
    pub max_keyframes: Option<usize>,
    pub strokes: Vec<StrokeInput>,
    pub candidates: Vec<CandidateFrameInput>,
    #[serde(default)]
    pub words: Vec<WordTimingInput>,
    #[serde(default)]
    pub clicks: Vec<ClickEventInput>,
    #[serde(default)]
    pub flags: Vec<u64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputKeyframe {
    pub index: usize,
    pub t_ms: u64,
    pub reason: String,
    pub file: String,
    pub clean_file: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crop_file: Option<String>,
    pub mark_ids: Vec<String>,
    pub event: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessVisualsResponse {
    pub marks: Vec<ClassifiedMark>,
    pub keyframes: Vec<OutputKeyframe>,
    pub contact_sheet: Option<String>,
}

fn bounds(points: &[[f32; 2]]) -> [f32; 4] {
    let Some(&[x, y]) = points.first() else {
        return [0.0; 4];
    };
    points.iter().fold([x, y, x, y], |b, p| {
        [b[0].min(p[0]), b[1].min(p[1]), b[2].max(p[0]), b[3].max(p[1])]
    })
}

fn dist(a: [f32; 2], b: [f32; 2]) -> f32 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}

fn ramanujan_perimeter(b: [f32; 4]) -> f32 {
    let (w, h) = (b[2] - b[0], b[3] - b[1]);
    PI / 2.0 * (3.0 * (w + h) - ((3.0 * w + h) * (w + 3.0 * h)).sqrt().max(0.0))
}

fn encloses(gap: f32, max_gap: f32, len: f32, b: [f32; 4], area: f32) -> bool {
    let (w, h) = (b[2] - b[0], b[3] - b[1]);
    let (big, small) = (w.max(h), w.min(h));
    gap < max_gap * big
        && len > 2.0 * big
        && small >= 18.0
        && area > 0.32 * w * h
        && (small > 0.42 * big || (small > 0.2 * big && gap < 0.6 * small && len <= 3.5 * ramanujan_perimeter(b)))
}

fn off_line(p: [f32; 2], a: [f32; 2], b: [f32; 2]) -> f32 {
    let d = dist(a, b).max(1e-5);
    ((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])).abs() / d
}

fn has_single_stroke_arrow(points: &[[f32; 2]], big: f32) -> bool {
    if points.len() < 4 {
        return false;
    }
    let start = points[0];
    let mut tip = 0usize;
    let mut turned = false;
    for (i, &p) in points.iter().enumerate() {
        let d = dist(start, p);
        let far = dist(start, points[tip]);
        let slack = (0.15 * far).min(16.0);
        if d >= far {
            tip = i;
        } else if far >= 0.5 * big && d < far - slack {
            turned = true;
            break;
        }
    }
    if !turned || tip == 0 || tip + 1 >= points.len() {
        return false;
    }
    let t = points[tip];
    let shaft = dist(start, t);
    if shaft < 24.0 || points[..tip].iter().any(|&p| off_line(p, start, t) > 0.12 * shaft) {
        return false;
    }
    let dir = [(t[0] - start[0]) / shaft, (t[1] - start[1]) / shaft];
    let side = |p: [f32; 2]| dir[0] * (p[1] - t[1]) - dir[1] * (p[0] - t[0]);
    let left = points[tip..].iter().map(|&p| side(p)).fold(0.0f32, f32::max);
    let right = points[tip..].iter().map(|&p| -side(p)).fold(0.0f32, f32::max);
    left.min(right) > 0.25 * left.max(right) && left.max(right) >= 6.0
}

pub fn classify_stroke_shape(stroke: &StrokeInput) -> MarkShape {
    if stroke.pin.is_some() {
        return MarkShape::Pin;
    }
    let fw = stroke.fw.max(1) as f32;
    let fh = stroke.fh.max(1) as f32;
    let pts: Vec<[f32; 2]> = stroke.points.iter().map(|p| [p[0] * fw, p[1] * fh]).collect();
    let Some(&first) = pts.first() else {
        return MarkShape::Tap;
    };
    let last = *pts.last().unwrap();
    let b = bounds(&pts);
    let (w, h) = (b[2] - b[0], b[3] - b[1]);
    let len: f32 = pts.windows(2).map(|p| dist(p[0], p[1])).sum();
    let chord = dist(first, last);
    let shoelace: f32 = pts
        .windows(2)
        .map(|p| p[0][0] * p[1][1] - p[1][0] * p[0][1])
        .sum::<f32>()
        + last[0] * first[1]
        - first[0] * last[1];

    if w.hypot(h) < 14.0 {
        MarkShape::Tap
    } else if encloses(chord, 0.35, len, b, 0.5 * shoelace.abs()) {
        MarkShape::Circle
    } else if chord > 0.88 * len {
        if w > 2.5 * h {
            MarkShape::Underline
        } else {
            MarkShape::Line
        }
    } else if has_single_stroke_arrow(&pts, w.max(h)) {
        MarkShape::Arrow
    } else {
        MarkShape::Mark
    }
}

pub fn classify_marks(strokes: &[StrokeInput], flags: &[u64]) -> Vec<ClassifiedMark> {
    let mut groups: Vec<Vec<usize>> = Vec::new();
    for (idx, s) in strokes.iter().enumerate().filter(|(_, s)| !s.laser) {
        if let Some(group) = groups.last_mut() {
            let prev = &strokes[*group.last().unwrap()];
            if prev.pin.is_none()
                && s.pin.is_none()
                && s.t0.saturating_sub(prev.t1) <= MARK_GAP_MS
                && group.len() < MAX_MARK_STROKES
            {
                group.push(idx);
                continue;
            }
        }
        groups.push(vec![idx]);
    }

    let mut marks: Vec<ClassifiedMark> = groups
        .into_iter()
        .enumerate()
        .map(|(i, group)| {
            let first = &strokes[group[0]];
            let all_pts: Vec<[f32; 2]> = group
                .iter()
                .flat_map(|&j| strokes[j].points.iter().copied())
                .collect();
            let shape = if group.len() == 1 {
                classify_stroke_shape(first)
            } else {
                // Multi-stroke arrow detection (main line + 1-2 short barb strokes near an end)
                let primary_shape = classify_stroke_shape(first);
                if matches!(primary_shape, MarkShape::Line | MarkShape::Underline) && group.len() <= 3 {
                    MarkShape::Arrow
                } else {
                    primary_shape
                }
            };
            let on = group.iter().find_map(|&j| strokes[j].on.clone());
            let desc = match shape {
                MarkShape::Circle => "circled",
                MarkShape::Arrow => "arrow",
                MarkShape::Underline => "underlined",
                MarkShape::Line => "line",
                MarkShape::Tap => "tapped",
                MarkShape::Pin => "pinned",
                MarkShape::Flag => "flagged",
                MarkShape::Mark => "marked",
            };
            let description = match &on {
                Some(label) if !label.is_empty() => format!("{desc} \"{label}\""),
                _ => desc.to_string(),
            };
            ClassifiedMark {
                id: format!("m{}", i + 1),
                t0: first.t0,
                t1: group.iter().map(|&j| strokes[j].t1).max().unwrap_or(first.t1),
                box_norm: bounds(&all_pts),
                shape,
                strokes: group,
                on,
                pin: first.pin,
                description,
            }
        })
        .collect();

    for (k, &flag_ms) in flags.iter().enumerate() {
        marks.push(ClassifiedMark {
            id: format!("f{}", k + 1),
            t0: flag_ms,
            t1: flag_ms,
            box_norm: [0.0, 0.0, 1.0, 1.0],
            shape: MarkShape::Flag,
            strokes: Vec::new(),
            on: None,
            pin: None,
            description: "flagged moment".to_string(),
        });
    }
    marks.sort_by_key(|m| m.t0);
    marks
}

const SPOKEN_CUES: &[(&str, bool)] = &[
    // Portuguese (PT-BR)
    ("agora", true),
    ("olha", true),
    ("olhe", true),
    ("veja", true),
    ("aqui", true),
    ("isto", false),
    ("isso", false),
    ("aí", false),
    ("ali", false),
    // English
    ("now", true),
    ("here", true),
    ("look", true),
    ("watch", true),
    ("this", false),
    ("that", false),
];

fn is_strong_spoken_cue(word: &str) -> bool {
    let clean: String = word
        .trim_matches(|c: char| !c.is_alphanumeric())
        .to_lowercase();
    SPOKEN_CUES.iter().any(|&(cue, strong)| strong && cue == clean)
}

#[derive(Clone)]
struct RgbaImage {
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}

fn decode_png_file(path: &Path) -> Result<RgbaImage, String> {
    let file = File::open(path).map_err(|e| format!("Failed opening PNG {}: {e}", path.display()))?;
    let mut decoder = png::Decoder::new(BufReader::new(file));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().map_err(|e| format!("Invalid PNG: {e}"))?;
    let mut buf = vec![0u8; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buf).map_err(|e| format!("PNG decode failed: {e}"))?;
    let bytes = &buf[..info.buffer_size()];
    let mut rgba = Vec::with_capacity((info.width * info.height * 4) as usize);
    match info.color_type {
        png::ColorType::Rgba => rgba.extend_from_slice(bytes),
        png::ColorType::Rgb => {
            for px in bytes.chunks_exact(3) {
                rgba.extend_from_slice(&[px[0], px[1], px[2], 255]);
            }
        }
        png::ColorType::Grayscale => {
            for &g in bytes {
                rgba.extend_from_slice(&[g, g, g, 255]);
            }
        }
        png::ColorType::GrayscaleAlpha => {
            for px in bytes.chunks_exact(2) {
                rgba.extend_from_slice(&[px[0], px[0], px[0], px[1]]);
            }
        }
        png::ColorType::Indexed => return Err("Unexpanded indexed PNG".to_string()),
    }
    Ok(RgbaImage {
        width: info.width,
        height: info.height,
        rgba,
    })
}

fn encode_png_file(img: &RgbaImage, path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let file = File::create(path).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = file.set_permissions(std::fs::Permissions::from_mode(0o600));
    }
    let mut encoder = png::Encoder::new(file, img.width, img.height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
    writer.write_image_data(&img.rgba).map_err(|e| e.to_string())
}

fn luma_thumb(img: &RgbaImage) -> [f32; THUMB_PIXELS] {
    let mut out = [0.0f32; THUMB_PIXELS];
    let (w, h) = (img.width as usize, img.height as usize);
    if w == 0 || h == 0 {
        return out;
    }
    for y in 0..THUMB_H {
        let sy = ((2 * y + 1) * h / (2 * THUMB_H)).min(h - 1);
        for x in 0..THUMB_W {
            let sx = ((2 * x + 1) * w / (2 * THUMB_W)).min(w - 1);
            let off = (sy * w + sx) * 4;
            out[y * THUMB_W + x] = (0.2126 * img.rgba[off] as f32
                + 0.7152 * img.rgba[off + 1] as f32
                + 0.0722 * img.rgba[off + 2] as f32)
                / 255.0;
        }
    }
    out
}

fn scene_diff(a: &[f32; THUMB_PIXELS], b: &[f32; THUMB_PIXELS]) -> f32 {
    let global = a.iter().zip(b).map(|(x, y)| (x - y).abs()).sum::<f32>() / THUMB_PIXELS as f32;
    let mut top = [0.0f32; 4];
    let (bw, bh) = (THUMB_W / 8, THUMB_H / 6);
    for by in 0..6 {
        for bx in 0..8 {
            let mut sum = 0.0f32;
            for y in by * bh..(by + 1) * bh {
                for x in bx * bw..(bx + 1) * bw {
                    let i = y * THUMB_W + x;
                    sum += (a[i] - b[i]).abs();
                }
            }
            let d = sum / (bw * bh) as f32;
            if d > top[3] {
                top[3] = d;
                top.sort_by(|x, y| y.total_cmp(x));
            }
        }
    }
    global.max((top[3] * 1.4).clamp(0.0, 1.0))
}

fn draw_disk(img: &mut RgbaImage, cx: i32, cy: i32, radius: i32, color: [u8; 4]) {
    let (w, h) = (img.width as i32, img.height as i32);
    let r2 = radius * radius;
    for dy in -radius..=radius {
        let y = cy + dy;
        if y < 0 || y >= h {
            continue;
        }
        for dx in -radius..=radius {
            if dx * dx + dy * dy > r2 {
                continue;
            }
            let x = cx + dx;
            if x < 0 || x >= w {
                continue;
            }
            let off = ((y * w + x) * 4) as usize;
            let a = color[3] as f32 / 255.0;
            for c in 0..3 {
                img.rgba[off + c] =
                    (color[c] as f32 * a + img.rgba[off + c] as f32 * (1.0 - a)).round() as u8;
            }
            img.rgba[off + 3] = 255;
        }
    }
}

fn stamp_strokes(img: &mut RgbaImage, strokes: &[&StrokeInput]) {
    let (w, h) = (img.width as f32, img.height as f32);
    let radius = ((h / 320.0).round() as i32).clamp(2, 5);
    for stroke in strokes {
        let color = stroke.color.unwrap_or([255, 59, 48, 235]);
        for pair in stroke.points.windows(2) {
            let x0 = pair[0][0] * w;
            let y0 = pair[0][1] * h;
            let x1 = pair[1][0] * w;
            let y1 = pair[1][1] * h;
            let steps = ((x1 - x0).hypot(y1 - y0).ceil() as usize).max(1);
            for s in 0..=steps {
                let t = s as f32 / steps as f32;
                let px = (x0 + (x1 - x0) * t).round() as i32;
                let py = (y0 + (y1 - y0) * t).round() as i32;
                draw_disk(img, px, py, radius, color);
            }
        }
        if stroke.points.len() == 1 {
            let p = stroke.points[0];
            draw_disk(img, (p[0] * w).round() as i32, (p[1] * h).round() as i32, radius + 1, color);
        }
    }
}

/// High-quality 2D box/area-averaging downscaler that preserves crisp UI typography and strokes.
fn downscale_img(img: &RgbaImage, max_w: u32, max_h: u32) -> RgbaImage {
    let scale = (max_w as f32 / img.width.max(1) as f32)
        .min(max_h as f32 / img.height.max(1) as f32)
        .min(1.0);
    if scale >= 0.999 {
        return img.clone();
    }
    let nw = ((img.width as f32 * scale).round() as u32).max(1);
    let nh = ((img.height as f32 * scale).round() as u32).max(1);
    let sw = img.width as usize;
    let sh = img.height as usize;
    let rx = img.width as f32 / nw as f32;
    let ry = img.height as f32 / nh as f32;
    let mut out = vec![0u8; (nw * nh * 4) as usize];

    for y in 0..nh {
        let sy0 = y as f32 * ry;
        let sy1 = ((y + 1) as f32 * ry).min(sh as f32);
        let y_start = (sy0.floor() as usize).min(sh - 1);
        let y_end = ((sy1.ceil() as usize).max(y_start + 1)).min(sh);
        for x in 0..nw {
            let sx0 = x as f32 * rx;
            let sx1 = ((x + 1) as f32 * rx).min(sw as f32);
            let x_start = (sx0.floor() as usize).min(sw - 1);
            let x_end = ((sx1.ceil() as usize).max(x_start + 1)).min(sw);

            let mut acc = [0.0f32; 4];
            let mut weight_sum = 0.0f32;
            for sy in y_start..y_end {
                let wy = ((sy as f32 + 1.0).min(sy1) - (sy as f32).max(sy0)).max(0.0);
                let row_off = sy * sw;
                for sx in x_start..x_end {
                    let wx = ((sx as f32 + 1.0).min(sx1) - (sx as f32).max(sx0)).max(0.0);
                    let w = wx * wy;
                    let off = (row_off + sx) * 4;
                    acc[0] += img.rgba[off] as f32 * w;
                    acc[1] += img.rgba[off + 1] as f32 * w;
                    acc[2] += img.rgba[off + 2] as f32 * w;
                    acc[3] += img.rgba[off + 3] as f32 * w;
                    weight_sum += w;
                }
            }
            let inv = if weight_sum > 0.0 { 1.0 / weight_sum } else { 0.0 };
            let dst_off = ((y * nw + x) * 4) as usize;
            out[dst_off] = (acc[0] * inv).round().clamp(0.0, 255.0) as u8;
            out[dst_off + 1] = (acc[1] * inv).round().clamp(0.0, 255.0) as u8;
            out[dst_off + 2] = (acc[2] * inv).round().clamp(0.0, 255.0) as u8;
            out[dst_off + 3] = (acc[3] * inv).round().clamp(0.0, 255.0) as u8;
        }
    }
    RgbaImage {
        width: nw,
        height: nh,
        rgba: out,
    }
}

/// Crops a native-resolution close-up around drawn marks when they occupy a small area of a wide screen.
fn crop_marked_region(img: &RgbaImage, mark_boxes: &[[f32; 4]]) -> Option<RgbaImage> {
    if mark_boxes.is_empty() || img.width < 320 || img.height < 200 {
        return None;
    }
    let mut min_x = 1.0f32;
    let mut min_y = 1.0f32;
    let mut max_x = 0.0f32;
    let mut max_y = 0.0f32;
    for b in mark_boxes {
        min_x = min_x.min(b[0].clamp(0.0, 1.0));
        min_y = min_y.min(b[1].clamp(0.0, 1.0));
        max_x = max_x.max(b[2].clamp(0.0, 1.0));
        max_y = max_y.max(b[3].clamp(0.0, 1.0));
    }
    let bw = (max_x - min_x).max(0.01);
    let bh = (max_y - min_y).max(0.01);
    // Skip redundant crop when marks already cover most of the frame.
    if bw * bh >= 0.45 {
        return None;
    }

    let w = img.width as f32;
    let h = img.height as f32;
    let cx = ((min_x + max_x) * 0.5) * w;
    let cy = ((min_y + max_y) * 0.5) * h;
    let target_w = ((bw * w * 3.0).max(760.0).max(w * 0.28)).min(w);
    let target_h = ((bh * h * 3.0).max(460.0).max(h * 0.34)).min(h);

    let x0 = (cx - target_w * 0.5).clamp(0.0, (w - target_w).max(0.0)).round() as u32;
    let y0 = (cy - target_h * 0.5).clamp(0.0, (h - target_h).max(0.0)).round() as u32;
    let cw = (target_w.round() as u32).min(img.width.saturating_sub(x0)).max(1);
    let ch = (target_h.round() as u32).min(img.height.saturating_sub(y0)).max(1);

    let mut rgba = vec![0u8; (cw * ch * 4) as usize];
    for row in 0..ch {
        let src_off = (((y0 + row) * img.width + x0) * 4) as usize;
        let dst_off = ((row * cw) * 4) as usize;
        let len = (cw * 4) as usize;
        rgba[dst_off..dst_off + len].copy_from_slice(&img.rgba[src_off..src_off + len]);
    }
    Some(RgbaImage {
        width: cw,
        height: ch,
        rgba,
    })
}

fn render_contact_sheet(frames: &[RgbaImage]) -> Option<RgbaImage> {
    if frames.is_empty() {
        return None;
    }
    let is_ultrawide = frames[0].width as f32 / frames[0].height.max(1) as f32 >= 1.9;
    let (cols, max_cell_w, max_cell_h): (u32, u32, u32) = match frames.len() {
        1 => (1, 1920, 1200),
        2 if is_ultrawide => (1, 1600, 900),
        2 => (2, 1280, 800),
        3..=4 => (2, 1280, 800),
        _ => (3, 960, 600),
    };

    let thumbs: Vec<RgbaImage> = frames
        .iter()
        .map(|frame| downscale_img(frame, max_cell_w, max_cell_h))
        .collect();

    let rows = (thumbs.len() as u32).div_ceil(cols);
    let gap: u32 = if thumbs.len() == 1 { 0 } else { 12 };
    let col_w = thumbs.iter().map(|t| t.width).max().unwrap_or(1);
    let mut row_heights = vec![0u32; rows as usize];
    for (idx, thumb) in thumbs.iter().enumerate() {
        let row = (idx as u32) / cols;
        row_heights[row as usize] = row_heights[row as usize].max(thumb.height);
    }

    let sheet_w = cols * col_w + (cols + 1) * gap;
    let sheet_h: u32 = row_heights.iter().sum::<u32>() + (rows + 1) * gap;
    let mut sheet = RgbaImage {
        width: sheet_w,
        height: sheet_h,
        rgba: vec![24u8; (sheet_w * sheet_h * 4) as usize],
    };
    for p in sheet.rgba.chunks_exact_mut(4) {
        p[0] = 20;
        p[1] = 20;
        p[2] = 24;
        p[3] = 255;
    }

    let mut row_y = vec![0u32; rows as usize];
    let mut cursor_y = gap;
    for r in 0..rows as usize {
        row_y[r] = cursor_y;
        cursor_y += row_heights[r] + gap;
    }

    for (idx, thumb) in thumbs.iter().enumerate() {
        let col = (idx as u32) % cols;
        let row = (idx as u32) / cols;
        let ox = gap + col * (col_w + gap) + (col_w - thumb.width) / 2;
        let oy = row_y[row as usize] + (row_heights[row as usize] - thumb.height) / 2;
        for y in 0..thumb.height {
            let src = (y * thumb.width * 4) as usize;
            let dst = (((oy + y) * sheet_w + ox) * 4) as usize;
            let len = (thumb.width * 4) as usize;
            sheet.rgba[dst..dst + len].copy_from_slice(&thumb.rgba[src..src + len]);
        }
    }
    Some(sheet)
}

pub fn process_capture_visuals(req: ProcessVisualsRequest) -> Result<ProcessVisualsResponse, String> {
    let marks = classify_marks(&req.strokes, &req.flags);
    let out_dir = Path::new(&req.output_dir);
    let frames_dir = out_dir.join("frames");
    let clean_dir = out_dir.join("frames-clean");
    std::fs::create_dir_all(&frames_dir).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&clean_dir).map_err(|e| e.to_string())?;

    let mut decoded: Vec<(u64, RgbaImage, [f32; THUMB_PIXELS])> = Vec::new();
    for cand in &req.candidates {
        if let Ok(img) = decode_png_file(Path::new(&cand.path)) {
            let thumb = luma_thumb(&img);
            decoded.push((cand.t_ms, img, thumb));
        }
    }
    decoded.sort_by_key(|(t, _, _)| *t);

    if decoded.is_empty() {
        return Ok(ProcessVisualsResponse {
            marks,
            keyframes: Vec::new(),
            contact_sheet: None,
        });
    }

    let nearest_idx = |t_ms: u64| -> usize {
        decoded
            .iter()
            .enumerate()
            .min_by_key(|(_, (ft, _, _))| ft.abs_diff(t_ms))
            .map(|(i, _)| i)
            .unwrap_or(0)
    };

    let budget = req.max_keyframes.unwrap_or(12).clamp(1, 24);
    struct Chosen {
        cand_idx: usize,
        reason: String,
        mark_indices: Vec<usize>,
        event: String,
    }
    let mut chosen: Vec<Chosen> = Vec::new();

    // 1. Group marks on the same screen into shared keyframes; screen changes cut new keyframes.
    for (mi, mark) in marks.iter().enumerate() {
        let cidx = nearest_idx(mark.t1);
        let can_merge = chosen.last().is_some_and(|prev| {
            !prev.mark_indices.is_empty()
                && mark.shape != MarkShape::Flag
                && mark.t1.saturating_sub(marks[prev.mark_indices[0]].t0) <= GROUP_MS
                && prev.mark_indices.len() < GROUP_STROKES
                && scene_diff(&decoded[prev.cand_idx].2, &decoded[cidx].2) < SAME_SCREEN_DIFF
        });
        if can_merge {
            let last = chosen.last_mut().unwrap();
            last.cand_idx = cidx;
            last.mark_indices.push(mi);
        } else {
            chosen.push(Chosen {
                cand_idx: cidx,
                reason: if mark.shape == MarkShape::Flag {
                    "flag".to_string()
                } else {
                    "mark".to_string()
                },
                mark_indices: vec![mi],
                event: mark.description.clone(),
            });
        }
    }

    // 2. Spoken cues (PT-BR & EN) with visual novelty
    for word in &req.words {
        if chosen.len() >= budget {
            break;
        }
        if !is_strong_spoken_cue(&word.text) {
            continue;
        }
        let cidx = nearest_idx(word.t0);
        let novel = chosen
            .iter()
            .all(|c| scene_diff(&decoded[c.cand_idx].2, &decoded[cidx].2) >= CUE_NOVELTY);
        if novel {
            chosen.push(Chosen {
                cand_idx: cidx,
                reason: "spoken_cue".to_string(),
                mark_indices: Vec::new(),
                event: format!("spoken cue \"{}\"", word.text.trim()),
            });
        }
    }

    // 3. Clicks and scene transitions if room remains
    for click in &req.clicks {
        if chosen.len() >= budget {
            break;
        }
        let cidx = nearest_idx(click.t_ms);
        let novel = chosen
            .iter()
            .all(|c| decoded[c.cand_idx].0.abs_diff(decoded[cidx].0) > 750 && scene_diff(&decoded[c.cand_idx].2, &decoded[cidx].2) >= CUE_NOVELTY);
        if novel {
            chosen.push(Chosen {
                cand_idx: cidx,
                reason: "click".to_string(),
                mark_indices: Vec::new(),
                event: click
                    .label
                    .as_deref()
                    .map(|l| format!("clicked \"{l}\""))
                    .unwrap_or_else(|| "click".to_string()),
            });
        }
    }

    // Always ensure at least the first frame is represented.
    if chosen.is_empty() {
        chosen.push(Chosen {
            cand_idx: 0,
            reason: "opening".to_string(),
            mark_indices: Vec::new(),
            event: "opening frame".to_string(),
        });
    }

    chosen.sort_by_key(|c| decoded[c.cand_idx].0);
    chosen.truncate(budget);

    let mut out_keyframes = Vec::with_capacity(chosen.len());
    let mut sheet_inputs = Vec::with_capacity(chosen.len());

    for (idx, item) in chosen.iter().enumerate() {
        let num = idx + 1;
        let (t_ms, ref clean_img, _) = decoded[item.cand_idx];
        let clean_rel = format!("frames-clean/frame-{num:02}.png");
        let stamped_rel = format!("frames/frame-{num:02}.png");
        encode_png_file(clean_img, &out_dir.join(&clean_rel))?;

        let mut stamped = clean_img.clone();
        let stroke_refs: Vec<&StrokeInput> = item
            .mark_indices
            .iter()
            .flat_map(|&mi| marks[mi].strokes.iter().filter_map(|&si| req.strokes.get(si)))
            .collect();
        stamp_strokes(&mut stamped, &stroke_refs);
        encode_png_file(&stamped, &out_dir.join(&stamped_rel))?;

        let mark_boxes: Vec<[f32; 4]> = item
            .mark_indices
            .iter()
            .filter(|&&mi| marks[mi].shape != MarkShape::Flag)
            .map(|&mi| marks[mi].box_norm)
            .collect();
        let crop_file = if let Some(cropped) = crop_marked_region(&stamped, &mark_boxes) {
            let crop_rel = format!("frames/frame-{num:02}-crop.png");
            encode_png_file(&cropped, &out_dir.join(&crop_rel))?;
            Some(crop_rel)
        } else {
            None
        };

        sheet_inputs.push(stamped);
        out_keyframes.push(OutputKeyframe {
            index: num,
            t_ms,
            reason: item.reason.clone(),
            file: stamped_rel,
            clean_file: clean_rel,
            crop_file,
            mark_ids: item.mark_indices.iter().map(|&mi| marks[mi].id.clone()).collect(),
            event: item.event.clone(),
        });
    }

    let contact_sheet = if let Some(sheet) = render_contact_sheet(&sheet_inputs) {
        let rel = "contact-sheet.png".to_string();
        encode_png_file(&sheet, &out_dir.join(&rel))?;
        Some(rel)
    } else {
        None
    };

    Ok(ProcessVisualsResponse {
        marks,
        keyframes: out_keyframes,
        contact_sheet,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_circle_underline_and_tap() {
        // Circle: 32 points around (0.5, 0.5) radius 0.1 on 1000x1000
        let circle_pts: Vec<[f32; 2]> = (0..=32)
            .map(|i| {
                let a = (i as f32 / 32.0) * 2.0 * PI;
                [0.5 + 0.1 * a.cos(), 0.5 + 0.1 * a.sin()]
            })
            .collect();
        let circle = StrokeInput {
            t0: 100,
            t1: 500,
            fw: 1000,
            fh: 1000,
            points: circle_pts,
            laser: false,
            pin: None,
            on: Some("Save".to_string()),
            color: None,
        };
        assert_eq!(classify_stroke_shape(&circle), MarkShape::Circle);

        let underline = StrokeInput {
            t0: 2500,
            t1: 2800,
            fw: 1000,
            fh: 1000,
            points: vec![[0.2, 0.5], [0.4, 0.5], [0.6, 0.5]],
            laser: false,
            pin: None,
            on: None,
            color: None,
        };
        assert_eq!(classify_stroke_shape(&underline), MarkShape::Underline);

        let marks = classify_marks(&[circle, underline], &[4000]);
        assert_eq!(marks.len(), 3);
        assert_eq!(marks[0].shape, MarkShape::Circle);
        assert_eq!(marks[1].shape, MarkShape::Underline);
        assert_eq!(marks[2].shape, MarkShape::Flag);
    }

    #[test]
    fn processes_png_candidates_into_stamped_keyframes_and_contact_sheet() {
        let dir = std::env::temp_dir().join(format!("lilka-vis-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let f1 = dir.join("cand1.png");
        let f2 = dir.join("cand2.png");
        encode_png_file(
            &RgbaImage { width: 160, height: 90, rgba: vec![240u8; 160 * 90 * 4] },
            &f1,
        )
        .unwrap();
        encode_png_file(
            &RgbaImage { width: 160, height: 90, rgba: vec![30u8; 160 * 90 * 4] },
            &f2,
        )
        .unwrap();

        let res = process_capture_visuals(ProcessVisualsRequest {
            output_dir: dir.to_string_lossy().into_owned(),
            duration_ms: 5000,
            max_keyframes: Some(6),
            strokes: vec![StrokeInput {
                t0: 1000,
                t1: 1400,
                fw: 160,
                fh: 90,
                points: vec![[0.2, 0.5], [0.8, 0.5]],
                laser: false,
                pin: None,
                on: Some("Header".to_string()),
                color: None,
            }],
            candidates: vec![
                CandidateFrameInput { t_ms: 1400, path: f1.to_string_lossy().into_owned(), reason_hint: None },
                CandidateFrameInput { t_ms: 3500, path: f2.to_string_lossy().into_owned(), reason_hint: None },
            ],
            words: vec![WordTimingInput { t0: 3400, t1: 3600, text: "olha".to_string() }],
            clicks: vec![],
            flags: vec![],
        })
        .unwrap();

        assert_eq!(res.keyframes.len(), 2);
        assert_eq!(res.keyframes[0].reason, "mark");
        assert_eq!(res.keyframes[1].reason, "spoken_cue");
        assert!(dir.join("contact-sheet.png").exists());
        assert!(dir.join("frames/frame-01.png").exists());
        assert!(dir.join("frames-clean/frame-01.png").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn contact_sheet_has_no_phantom_corner_dot_keeps_high_res_and_generates_mark_crop() {
        let dir = std::env::temp_dir().join(format!("lilka-vis-hd-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        // Dark 1920x804 ultrawide frame with a single small circle in the center.
        let mut rgba = vec![0u8; 1920 * 804 * 4];
        for px in rgba.chunks_exact_mut(4) {
            px.copy_from_slice(&[24, 24, 28, 255]);
        }
        let cand = dir.join("ultrawide.png");
        encode_png_file(&RgbaImage { width: 1920, height: 804, rgba }, &cand).unwrap();

        let circle_pts: Vec<[f32; 2]> = (0..=24)
            .map(|i| {
                let a = (i as f32 / 24.0) * 2.0 * PI;
                [0.52 + 0.02 * a.cos(), 0.17 + 0.02 * a.sin()]
            })
            .collect();

        let res = process_capture_visuals(ProcessVisualsRequest {
            output_dir: dir.to_string_lossy().into_owned(),
            duration_ms: 4000,
            max_keyframes: Some(6),
            strokes: vec![StrokeInput {
                t0: 1000,
                t1: 1500,
                fw: 1920,
                fh: 804,
                points: circle_pts,
                laser: false,
                pin: None,
                on: None,
                color: Some([255, 69, 58, 255]),
            }],
            candidates: vec![CandidateFrameInput {
                t_ms: 1500,
                path: cand.to_string_lossy().into_owned(),
                reason_hint: None,
            }],
            words: vec![],
            clicks: vec![],
            flags: vec![],
        })
        .unwrap();

        assert_eq!(res.keyframes.len(), 1);
        assert_eq!(res.keyframes[0].crop_file.as_deref(), Some("frames/frame-01-crop.png"));
        assert!(dir.join("frames/frame-01-crop.png").exists());

        let sheet = decode_png_file(&dir.join("contact-sheet.png")).unwrap();
        // Single 1920x804 frame stays crisp full 1920x804 (no tiny 504x294 letterbox).
        assert_eq!((sheet.width, sheet.height), (1920, 804));
        // Top-left corner must NOT contain any synthetic red dot.
        let top_left_off = ((14 * sheet.width + 14) * 4) as usize;
        assert_eq!(&sheet.rgba[top_left_off..top_left_off + 3], &[24, 24, 28]);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
