import { describe, expect, it } from 'vitest';
import { computeCollisionAudioParams, computeOrbitalAudioParams } from '../src/audio/spaceAudio';
import { predictBodyTrajectory, type PredictorBodySnapshot } from '../src/physics/predictor';

describe('Predicted Orbit Preview (80 bước) & Space Audio Mapping', () => {
  const centralStar: PredictorBodySnapshot[] = [
    {
      id: 'sun',
      name: 'Helios',
      mass: 250,
      radius: 2.5,
      position: { x: 0, y: 0, z: 0 },
      velocity: { x: 0, y: 0, z: 0 }
    }
  ];

  it('dự đoán đúng 80 bước quỹ đạo tròn ổn định (bound, không va chạm)', () => {
    const r = 16;
    const vCircular = Math.sqrt(250 / r);
    const predicted = predictBodyTrajectory(
      centralStar,
      {
        mass: 1.5,
        radius: 0.8,
        position: { x: r, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: vCircular }
      },
      { G: 1.0, softening: 0.15, steps: 80, stepDt: 0.12, substeps: 2 }
    );

    expect(predicted.points.length).toBe(81);
    expect(predicted.classification).toBe('bound');
    expect(predicted.willCollide).toBe(false);

    // Mọi điểm trên quỹ đạo tròn đều phải duy trì bán kính gần 16
    for (const pt of predicted.points) {
      const dist = Math.hypot(pt.x, pt.y, pt.z);
      expect(dist).toBeGreaterThan(14.5);
      expect(dist).toBeLessThan(17.5);
    }
  });

  it('phân loại đúng quỹ đạo thoát ly (escape) khi vận tốc vượt vận tốc thoát ly', () => {
    const r = 16;
    const vEscape = Math.sqrt((2 * 250) / r);
    const predicted = predictBodyTrajectory(
      centralStar,
      {
        mass: 1.0,
        radius: 0.7,
        position: { x: r, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: vEscape * 1.45 }
      },
      { G: 1.0, softening: 0.15, steps: 80, stepDt: 0.12, substeps: 2 }
    );

    expect(predicted.classification).toBe('escape');
    expect(predicted.willCollide).toBe(false);
    expect(predicted.launchSpeed).toBeGreaterThan(predicted.escapeSpeed);
  });

  it('phát hiện sớm va chạm khi bắn trực diện về phía ngôi sao trung tâm', () => {
    const predicted = predictBodyTrajectory(
      centralStar,
      {
        mass: 1.0,
        radius: 0.8,
        position: { x: 14, y: 0, z: 0 },
        velocity: { x: -4.5, y: 0, z: 0 }
      },
      { G: 1.0, softening: 0.15, steps: 80, stepDt: 0.12, substeps: 2, enableCollisions: true }
    );

    expect(predicted.willCollide).toBe(true);
    expect(predicted.classification).toBe('collision');
    expect(predicted.collisionBodyId).toBe('sun');
    expect(predicted.collisionBodyName).toBe('Helios');
    expect(predicted.collisionPoint).toBeDefined();
    expect(predicted.points.length).toBeLessThan(81);
  });

  it('ánh xạ âm thanh không gian đơn điệu theo vận tốc quỹ đạo và năng lượng va chạm', () => {
    const slowDrone = computeOrbitalAudioParams(1.2, true);
    const fastDrone = computeOrbitalAudioParams(12.0, true);
    const pausedDrone = computeOrbitalAudioParams(12.0, false);

    expect(fastDrone.baseFreqHz).toBeGreaterThan(slowDrone.baseFreqHz);
    expect(fastDrone.filterCutoffHz).toBeGreaterThan(slowDrone.filterCutoffHz);
    expect(pausedDrone.droneGain).toBeLessThan(fastDrone.droneGain);

    const lightHit = computeCollisionAudioParams(2);
    const heavyHit = computeCollisionAudioParams(850);

    expect(heavyHit.intensity).toBeGreaterThan(lightHit.intensity);
    expect(heavyHit.durationSec).toBeGreaterThan(lightHit.durationSec);
    expect(heavyHit.peakGain).toBeGreaterThan(lightHit.peakGain);
    expect(heavyHit.endFreqHz).toBeLessThan(lightHit.endFreqHz);
  });
});
