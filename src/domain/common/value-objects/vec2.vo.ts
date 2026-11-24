/**
 * Неизменяемый 2D-вектор в координатах арены.
 * Начало координат — левый верхний угол, ось Y направлена вниз.
 */
export class Vec2 {
    static readonly zero = new Vec2(0, 0);

    constructor(
        readonly x: number,
        readonly y: number,
    ) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            throw new Error("Vec2 components must be finite numbers");
        }
    }

    static create(x: number, y: number): Vec2 {
        return new Vec2(x, y);
    }

    static lerp(a: Vec2, b: Vec2, t: number): Vec2 {
        return new Vec2(
            a.x + (b.x - a.x) * t,
            a.y + (b.y - a.y) * t,
        );
    }

    add(other: Vec2): Vec2 {
        return new Vec2(this.x + other.x, this.y + other.y);
    }

    sub(other: Vec2): Vec2 {
        return new Vec2(this.x - other.x, this.y - other.y);
    }

    scale(factor: number): Vec2 {
        return new Vec2(this.x * factor, this.y * factor);
    }

    lengthSquared(): number {
        return this.x * this.x + this.y * this.y;
    }

    length(): number {
        return Math.sqrt(this.lengthSquared());
    }

    /** Единичный вектор того же направления; для нулевого вектора — нулевой. */
    normalize(): Vec2 {
        const length = this.length();

        if (length < 1e-9) {
            return Vec2.zero;
        }

        return this.scale(1 / length);
    }

    distanceTo(other: Vec2): number {
        return this.sub(other).length();
    }

    /** Расстояние от точки до отрезка a–b. */
    distanceToSegment(a: Vec2, b: Vec2): number {
        const ab = b.sub(a);
        const lengthSquared = ab.lengthSquared();

        if (lengthSquared < 1e-18) {
            return this.distanceTo(a);
        }

        const ap = this.sub(a);
        const t = Math.max(0, Math.min(1, (ap.x * ab.x + ap.y * ab.y) / lengthSquared));

        return this.distanceTo(a.add(ab.scale(t)));
    }

    isZero(): boolean {
        return this.lengthSquared() < 1e-18;
    }

    equals(other: Vec2): boolean {
        return this.x === other.x && this.y === other.y;
    }
}

export default Vec2;
