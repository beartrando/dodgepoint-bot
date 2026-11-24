/** Порт источника случайности: позволяет тестировать поведение бота детерминированно. */
export interface RandomSource {
    /** Число в диапазоне [0, 1). */
    next(): number;
}

export const mathRandomSource: RandomSource = {
    next: () => Math.random(),
};

export default RandomSource;
