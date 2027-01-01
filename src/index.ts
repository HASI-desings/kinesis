/**
 * KINESIS public API. Scenes import everything from 'kinesis'.
 */
export { comp, Comp, CompBuilder, Layer, isComp, staggerOrder, FORMATS, BLEND_MODES } from './core/comp.ts';
export type {
  CompOptions, LayerOptions, TextOptions, SolidOptions, ShapeLayerOptions, ImageOptions, VideoOptions, PrecompOptions,
  CameraOptions, ParticleOptions, MaskSpec, MatteMode, BlendMode, Gradient, RenderTree, EvalLayer, FormatName, Vec,
} from './core/comp.ts';
export { key, expr, wiggle, Track, isTrack, interpolate, remapLinear as linear, remapEase as ease } from './core/property.ts';
export type { Prop, ExprCtx, KeyframeSpec, LoopType } from './core/property.ts';
export { easings, easingNames, cubicBezier, spring, springPosition, toEase } from './core/easing.ts';
export type { EaseLike, EaseName, SpringOptions } from './core/easing.ts';
export { toFrames, fmtTime } from './core/time.ts';
export type { TimeLike } from './core/time.ts';
export { rng, noise1, noise2, fbm1, hash32 } from './core/noise.ts';
export { parseColor, mixColor, toCss, toHex, contrastRatio, luminance, lighten, withAlpha } from './core/color.ts';
export {
  rectPath, ellipsePath, polygonPath, starPath, polyPath, parseSvgPath, toSvgPath, trimPath, morphPath, pathBounds,
  pathLength, pointAt, roundCorners, offsetPath, transformPath, mergePaths,
} from './core/path.ts';
export type { Path, Vec2 } from './core/path.ts';
export { rect, ellipse, circle, polygon, star, path, line, group, gradient } from './core/shapes.ts';
export type { ShapeItem, ShapeStyle, Repeater, Paint } from './core/shapes.ts';
export { fx, EFFECT_NAMES } from './core/effects.ts';
export type { EffectSpec } from './core/effects.ts';
export { reveal, exit, typewriter, decode, scramble, selectAmount, glyphState } from './core/text.ts';
export type { TextAnimator, TextAnimProps, RangeSelector, StaggerSelector } from './core/text.ts';
export { overshoot, anticipate, followThrough, tween, inOut, pulse, scaleTime, addTime } from './core/motion.ts';
export { speedRamp, bpmGrid, everyNth, parseSubtitles, chunkCues, wordCues } from './core/edit.ts';
export type { Cue, CueWord, RampKey } from './core/edit.ts';
export { PhysicsWorld } from './core/physics.ts';
export { mesh, MATERIALS } from './core/mesh.ts';
export type { Geometry, Material, Object3D, Light3D, Camera3D, Scene3DOptions } from './core/mesh.ts';
export type { BodyOptions, PhysicsOptions } from './core/physics.ts';
export { Tracker } from './core/tracking.ts';
export type { TrackOptions, TrackData } from './core/tracking.ts';
export { TRANSITIONS } from './core/timeline.ts';
export type { Clip, SequenceOptions, SoundOptions, CaptionOptions, TransitionName } from './core/timeline.ts';
export { KinesisError } from './core/errors.ts';
export * as matrix from './core/matrix.ts';
