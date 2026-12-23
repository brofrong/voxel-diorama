import { expect, test } from 'bun:test';

import { photoSizes, videoSize } from './photo.ts';

test('photoSizes: первым — экран зрителя, без повтора готовых размеров', () => {
	const retina = photoSizes({ width: 1512, height: 982, ratio: 2 });
	expect(retina[0]).toMatchObject({ width: 3024, height: 1964 });
	expect(retina).toHaveLength(4);
	const uhd = photoSizes({ width: 1920, height: 1080, ratio: 2 });
	expect(uhd.filter((s) => s.width === 3840)).toHaveLength(1);
});

test('videoSize: чётные стороны, не больше 4K по площади, пропорции те же', () => {
	expect(videoSize({ width: 1281, height: 721 })).toEqual({ width: 1282, height: 722 });
	const big = videoSize({ width: 6016, height: 3384 });
	expect(big).toEqual({ width: 3840, height: 2160 });
});
