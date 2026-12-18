import ConnectToBattleUseCase, {ConnectToBattleConfig} from "./connect-to-battle";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import HttpClient from "../../../infrastructure/http/client";
import AuthService from "../../../infrastructure/auth/service";
import * as battleProto from "../../../contracts/proto/battle";

const B1 = new BattleId("b1");
const CONFIG: ConnectToBattleConfig = {retryInterval: 1, maxStartRejections: 3, maxQueuePolls: 2, maxInits: 1, maxStartBackoff: 4, goneTtl: 60, attemptStaleAfter: 30};

const props = (status: battleProto.BattleStatus, id = "b1", map?: object) => ({properties: {id, status, map}});

function build(initResponses: object[], playing = () => false, now = () => 0, config: ConnectToBattleConfig = CONFIG) {
    const scheduled: Array<() => void> = [];
    const delays: number[] = [];
    const http = {
        post: jest.fn(async (uri: string) => (uri === "battle/init" ? initResponses.shift() : {})),
        get: jest.fn().mockResolvedValue(props(battleProto.BattleStatus.STARTED, "b1", {width: 2000, height: 1500})),
    };
    const send = jest.fn().mockResolvedValue(undefined);
    const auth = {ensureAuthenticated: jest.fn().mockResolvedValue(undefined), accessToken: {value: "t"}};

    const metrics = {invited: jest.fn(), startSent: jest.fn(), startRejected: jest.fn(), joined: jest.fn(), gaveUp: jest.fn()};

    const useCase = new ConnectToBattleUseCase(
        http as unknown as HttpClient,
        auth as unknown as AuthService,
        send,
        config,
        undefined,
        (callback, delayMs) => {
            scheduled.push(callback);
            delays.push(delayMs);
        },
        playing,
        now,
        metrics,
    );

    const run = async () => {
        const next = scheduled.shift();

        next?.();
        await new Promise(resolve => setImmediate(resolve));
    };

    const starts = () => send.mock.calls.filter(([r]) => r.start).length;
    const inits = () => http.post.mock.calls.filter(([uri]) => uri === "battle/init").length;
    const leaves = () => http.post.mock.calls.filter(([uri]) => uri === "battle/leave").map(([, o]) => o.body.battleId);

    return {useCase, scheduled, delays, http, run, starts, inits, leaves, send, metrics};
}

describe("ConnectToBattleUseCase: бот пула только в одной битве (DODGEPOINT-39)", () => {
    it("свободный идёт по приглашению; пока входит, играет или только что вошёл — нет", async () => {
        let playing = false;
        let now = 0;
        const {useCase, inits} = build(
            [props(battleProto.BattleStatus.STARTED), props(battleProto.BattleStatus.STARTED, "b2")],
            () => playing,
            () => now,
        );

        expect(await useCase.invite(B1)).toBe(true);
        await new Promise(resolve => setImmediate(resolve));
        expect(await useCase.invite(new BattleId("b2"))).toBe(false); // входит в b1

        await useCase.startResult("b1", true);
        expect(await useCase.invite(new BattleId("b2"))).toBe(false); // только что вошёл, снимка ещё нет

        now = ConnectToBattleUseCase.JOIN_GRACE_MS;
        playing = true;
        expect(await useCase.invite(new BattleId("b2"))).toBe(false); // играет

        playing = false; // вышел (уступил место) или битва закончилась
        expect(await useCase.invite(new BattleId("b2"))).toBe(true);
        expect(inits()).toBe(2);
    });
});

describe("ConnectToBattleUseCase", () => {
    it("битва сформирована — по WebSocket уходит start; принят — карта из свойств", async () => {
        const {useCase, starts, http} = build([props(battleProto.BattleStatus.MATCHED)]);

        await useCase.execute(B1);

        expect(http.post).toHaveBeenCalledWith("battle/init", expect.objectContaining({
            body: {battleId: "b1", type: "PARTICIPANT_TYPE_BOT"},
        }));
        expect(starts()).toBe(1);

        await useCase.startResult("b1", true);

        expect(http.get).toHaveBeenCalledWith("battle/getProperties?battleId=b1", expect.anything());
        expect(useCase.map("b1")).toEqual({width: 2000, height: 1500});
    });

    it("битва в очереди — initBattle повторяется раз в секунду (heartbeat), потом start", async () => {
        const {useCase, scheduled, run, starts, inits} = build([
            props(battleProto.BattleStatus.CREATED),
            props(battleProto.BattleStatus.STARTED, "b1", {width: 100, height: 100}),
        ]);

        await useCase.execute(B1);

        expect(starts()).toBe(0);
        expect(scheduled).toHaveLength(1);

        await run();

        expect(inits()).toBe(2);
        expect(starts()).toBe(1);
        expect(useCase.map("b1")).toEqual({width: 100, height: 100});
    });

    it("очередь не собралась за maxQueuePolls — бот уходит из неё", async () => {
        const created = () => props(battleProto.BattleStatus.CREATED);
        const {useCase, run, leaves, scheduled} = build([created(), created(), created()]);

        await useCase.execute(B1);
        await run();
        await run();

        expect(leaves()).toEqual(["b1"]);
        expect(scheduled).toHaveLength(0);
    });

    it("отказ на start — повтор через секунду; после maxStartRejections — initBattle заново", async () => {
        const matched = () => props(battleProto.BattleStatus.MATCHED);
        const {useCase, run, starts, inits} = build([matched(), matched()]);

        await useCase.execute(B1);
        await useCase.startResult("b1", false);
        await run();
        await useCase.startResult("b1", false);
        await run();

        expect(starts()).toBe(3);

        await useCase.startResult("b1", false);
        await run();

        expect(inits()).toBe(2);
        expect(starts()).toBe(4);
    });

    it("TASK-17: engine не принимает бота — число start ограничено, причина видна в метрике", async () => {
        const matched = () => props(battleProto.BattleStatus.MATCHED);
        const {useCase, run, scheduled, send, metrics} = build([matched(), matched(), matched()]);

        await useCase.invite(B1);
        await new Promise(resolve => setImmediate(resolve));

        for (let i = 0; i < 50; i++) {
            await useCase.startResult("b1", false);
            await run();
        }

        expect(send).toHaveBeenCalledTimes(CONFIG.maxStartRejections * (CONFIG.maxInits + 1));
        expect(scheduled).toHaveLength(0);
        expect(metrics.gaveUp.mock.calls).toEqual([["start_rejected"]]);
        expect(metrics.startRejected).toHaveBeenCalledTimes(6);
        expect(metrics.joined).not.toHaveBeenCalled();
        expect(useCase.isFree()).toBe(true);
    });

    it("после maxInits серий отказов бот сдаётся", async () => {
        const matched = () => props(battleProto.BattleStatus.MATCHED);
        const {useCase, run, scheduled} = build([matched(), matched()]);

        await useCase.execute(B1);

        for (let series = 0; series < 2; series++) {
            for (let i = 0; i < CONFIG.maxStartRejections; i++) {
                await useCase.startResult("b1", false);
                await run();
            }
        }

        expect(scheduled).toHaveLength(0);
        await useCase.startResult("b1", false);
        expect(scheduled).toHaveLength(0);
    });

    it("битвы уже нет и matchmaking поставил бота в новую очередь — бот из неё уходит", async () => {
        const {useCase, starts, leaves} = build([props(battleProto.BattleStatus.CREATED, "other")]);

        await useCase.execute(B1);

        expect(leaves()).toEqual(["other"]);
        expect(starts()).toBe(0);
    });

    it("битва завершена — не подключается", async () => {
        const {useCase, starts, scheduled} = build([props(battleProto.BattleStatus.FINISHED)]);

        await useCase.execute(B1);

        expect(starts()).toBe(0);
        expect(scheduled).toHaveLength(0);
    });

    it("карта запрашивается, только пока её нет (TASK-29)", async () => {
        const {useCase, http, run} = build([]);

        http.get.mockResolvedValueOnce(props(battleProto.BattleStatus.STARTED));

        await useCase.ensureMap("b1");
        await useCase.ensureMap("b1"); // снимки идут чаще, чем retryInterval
        expect(http.get).toHaveBeenCalledTimes(1);

        await run();
        await useCase.ensureMap("b1");
        expect(http.get).toHaveBeenCalledTimes(2);
        expect(useCase.map("b1")).toEqual({width: 2000, height: 1500});

        await useCase.ensureMap("b1");
        expect(http.get).toHaveBeenCalledTimes(2);
    });
});

describe("ConnectToBattleUseCase: битвы нет в matchmaking и отказы engine (TASK-36)", () => {
    const notFound = {error: {code: 3, details: "battle b1 not found"}};

    it("NotFound от initBattle — бот сдаётся и больше не входит в эту битву, пока помнит её", async () => {
        let now = 0;
        const {useCase, inits, metrics} = build([notFound, props(battleProto.BattleStatus.STARTED)], () => false, () => now);

        await useCase.execute(B1);

        expect(metrics.gaveUp).toHaveBeenCalledWith("battle_not_found");
        expect(useCase.isGone("b1")).toBe(true);
        expect(useCase.isFree()).toBe(true);

        await useCase.execute(B1);
        await useCase.execute(B1);
        expect(inits()).toBe(1);

        now = CONFIG.goneTtl * 1000;
        expect(useCase.isGone("b1")).toBe(false);
        await useCase.execute(B1);
        expect(inits()).toBe(2);
    });

    it("код ошибки именем (proto3 JSON) тоже распознаётся", async () => {
        const {useCase} = build([{error: {code: "NOT_FOUND"}}]);

        await useCase.execute(B1);

        expect(useCase.isGone("b1")).toBe(true);
    });

    it("прочие отказы initBattle битву не помечают", async () => {
        const {useCase, metrics} = build([{error: {code: 2}}]);

        await useCase.execute(B1);

        expect(metrics.gaveUp).toHaveBeenCalledWith("init_failed");
        expect(useCase.isGone("b1")).toBe(false);
    });

    it("отказ на start — пауза растёт вдвое до maxStartBackoff, бот не долбит engine", async () => {
        const {useCase, delays, run, starts} = build(
            [props(battleProto.BattleStatus.MATCHED)], () => false, () => 0, {...CONFIG, maxStartRejections: 10},
        );

        await useCase.execute(B1);
        expect(starts()).toBe(1);

        for (let i = 0; i < 5; i++) {
            await useCase.startResult("b1", false);
            await run();
        }

        expect(delays).toEqual([1000, 2000, 4000, 4000, 4000]);
        expect(starts()).toBe(6);
    });
});

describe("ConnectToBattleUseCase: зависшая попытка входа (TASK-50)", () => {
    it("на BattleStart нет ответа дольше attemptStaleAfter — попытка брошена, бот снова свободен", async () => {
        let now = 0;
        const {useCase, starts, metrics} = build([props(battleProto.BattleStatus.STARTED)], () => false, () => now);

        expect(await useCase.invite(B1)).toBe(true);
        await new Promise(resolve => setImmediate(resolve));
        expect(starts()).toBe(1);

        now = 29_999;
        expect(useCase.isFree()).toBe(false);

        now = 30_000;
        expect(useCase.isFree()).toBe(true);
        expect(metrics.gaveUp).toHaveBeenCalledWith("stalled");

        // Опоздавший ответ по брошенной попытке ничего не меняет.
        await useCase.startResult("b1", true);
        expect(useCase.isFree()).toBe(true);
    });

    it("попытка, которая движется (повторы start), не считается зависшей", async () => {
        let now = 0;
        const {useCase, run, metrics} = build([props(battleProto.BattleStatus.STARTED)], () => false, () => now);

        await useCase.execute(B1);
        now = 20_000;
        await useCase.startResult("b1", false);
        now = 45_000;
        await run();

        expect(useCase.isFree()).toBe(false);
        expect(metrics.gaveUp).not.toHaveBeenCalled();
    });
});

describe("ConnectToBattleUseCase: BattleStart без очереди (TASK-84)", () => {
    it("start уходит в WebSocket сразу; пока вход идёт — isJoining", async () => {
        const {useCase, send} = build([props(battleProto.BattleStatus.STARTED)]);

        await useCase.execute(B1);

        expect(send).toHaveBeenCalledTimes(1);
        expect(send.mock.calls[0][0].start).toEqual({battleId: "b1", type: battleProto.ParticipantType.PARTICIPANT_TYPE_BOT});
        expect(useCase.isJoining("b1")).toBe(true);

        await useCase.startResult("b1", true);
        expect(useCase.isJoining("b1")).toBe(false);
    });

    it("соединения нет — ошибка отправки не роняет вход, попытка остаётся до stalled", async () => {
        const {useCase, send} = build([props(battleProto.BattleStatus.STARTED)]);
        send.mockRejectedValueOnce(new Error("WebSocket is not connected"));

        await expect(useCase.execute(B1)).resolves.toBeUndefined();
        expect(useCase.isJoining("b1")).toBe(true);
    });
});
