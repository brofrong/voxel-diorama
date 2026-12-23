import { expect, test } from 'bun:test';

import type { TourShot } from '../types.ts';
import { autoTour, clearTour, tourLength, tourPose } from './tour.ts';

const camera = {
	position: [100, 80, 100] as [number, number, number],
	target: [48, 12, 48] as [number, number, number],
	autoRotate: true,
	minDistance: 10,
	maxDistance: 300,
	tiltShift: 0,
};

test('облёт по умолчанию кончается почти ракурсом автора и не уходит под землю', () => {
	const shots = autoTour({ size: [96, 48, 96], camera });
	const total = tourLength(shots);
	for (let t = 0; t < total; t += 0.25) expect(tourPose(shots, t).position[1]).toBeGreaterThan(0);
	const last = tourPose(shots, total - 1e-6);
	expect(last.target).toEqual(camera.target.map((v) => expect.closeTo(v, 3)) as never);
});

test('позы идут от from к to, затем следующий кадр, затем сначала', () => {
	const pose = (x: number) => ({
		position: [x, 1, 0] as [number, number, number],
		target: [0, 0, 0] as [number, number, number],
	});
	const shots: TourShot[] = [
		{ from: pose(0), to: pose(10), seconds: 2 },
		{ from: pose(100), to: pose(50), seconds: 4 },
	];
	expect(tourPose(shots, 0).position[0]).toBe(0);
	expect(tourPose(shots, 1).position[0]).toBeCloseTo(5);
	expect(tourPose(shots, 2).position[0]).toBe(100);
	expect(tourPose(shots, 4).position[0]).toBeCloseTo(75);
	expect(tourPose(shots, 6).position[0]).toBe(0);
});

test('clearTour поднимает только кадр, упёршийся в стену', () => {
	const point = (x: number) => ({
		position: [x, 5, 0] as [number, number, number],
		target: [x, 0, 50] as [number, number, number],
	});
	const shots: TourShot[] = [
		{ from: point(0), to: point(5), seconds: 2 },
		{ from: point(500), to: point(505), seconds: 2 },
	];
	// Стена высотой 16 в плоскости z = 4 — только перед первым кадром.
	const [first, second] = clearTour(shots, (o, d) => {
		if (o[0] > 250 || d[2] <= 0) return Infinity;
		const t = (4 - o[2]) / d[2];
		return o[1] + d[1] * t < 16 ? t : Infinity;
	});
	expect(first.from.position[1]).toBeGreaterThan(14);
	expect(first.from.target).toEqual([0, 0, 50]);
	expect(second).toEqual(shots[1]);
});
