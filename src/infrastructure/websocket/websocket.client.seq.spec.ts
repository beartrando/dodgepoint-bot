import WebSocket from "ws";
import * as streamingProto from "../../contracts/proto/streaming";
import WebsocketClient from "./websocket.client";

jest.mock("@shared/otel", () => ({
    injectTraceparent: () => "",
    LOW_PRIORITY: {},
    SpanKind: {PRODUCER: 3},
    withSpan: (_name: string, fn: () => unknown) => fn(),
}));

/** Номера управляющих пакетов бота (DODGEPOINT-31): engine считает разрывы seq по битве. */
describe("WebsocketClient: seq управляющих пакетов", () => {
    const sent: streamingProto.BattleRequest[] = [];
    const ws = {
        readyState: WebSocket.OPEN,
        send: (data: Uint8Array) => sent.push(streamingProto.BattleRequest.decode(data)),
    };
    const client = new WebsocketClient({} as any, {} as any, {} as any, {} as any);

    (client as any).ws = ws;

    beforeEach(() => sent.splice(0));

    const move = (battleId: string, seq: number) => streamingProto.BattleRequest.create({
        move: {battleId, seq, intent: {move: {x: 1, y: 0}}},
    });

    it("номер из BattlePilotStepUseCase (в рамках битвы) не затирается счётчиком соединения", async () => {
        // Бот в двух битвах: номера идут подряд в каждой.
        for (const [battleId, seq] of [["a", 1], ["b", 1], ["a", 2], ["b", 2], ["a", 3]] as const) {
            await client.send(move(battleId, seq));
        }

        expect(sent.map(r => `${r.move!.battleId}:${r.move!.seq}`)).toEqual(["a:1", "b:1", "a:2", "b:2", "a:3"]);
    });

    it("пакет без номера получает номер соединения", async () => {
        await client.send(move("a", 0));
        await client.send(move("a", 0));

        const [first, second] = sent.map(r => r.move!.seq);

        expect(first).toBeGreaterThan(0);
        expect(second).toBe(first + 1);
    });
});
