import { beforeEach, describe, expect, it, vi } from "vitest";

const { upsertMock } = vi.hoisted(() => ({
  upsertMock: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn(() => ({ upsert: upsertMock })),
  },
}));

import { registerPunch } from "./ponto-store";

describe("ponto synchronization", () => {
  beforeEach(() => {
    upsertMock.mockReset();
  });

  it("reports a Supabase error instead of confirming an unsaved punch", async () => {
    upsertMock.mockResolvedValue({
      error: { message: "permission denied" },
    });

    await expect(registerPunch("employee-1")).rejects.toThrow(
      "Não foi possível salvar o ponto no Supabase: permission denied",
    );
    expect(upsertMock).toHaveBeenCalledOnce();
  });
});
