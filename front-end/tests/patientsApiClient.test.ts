import {
  createPatientsApiClient,
  PatientsApiError,
} from "../src/features/patients/api/patientsApiClient";

type FetchMock = jest.MockedFunction<typeof fetch>;

function createFetchMock(): FetchMock {
  return jest.fn() as unknown as FetchMock;
}

describe("patients api client", () => {
  it("lists patients with filters and maps response", async () => {
    const fetchMock = createFetchMock();
    fetchMock.mockResolvedValue({
      ok: true,
      text: async () =>
        JSON.stringify([
          {
            id: "patient-1",
            full_name: "Paciente Aurora",
            preferred_name: "Aurora",
            email: "aurora@cori.dev",
            phone: "+5565999990001",
            preferred_contact_channel: "whatsapp",
            profile_source: "manual",
            whatsapp_number_valid: true,
            next_session: {
              id: "A",
              scheduled_start_at: "2026-03-20T11:00Z",
              status: "scheduled",
              patient_response: "declined",
            },
            updated_at: "2026-03-17T20:00:00Z",
          },
        ]),
    } as Response);

    const client = createPatientsApiClient({
      baseUrl: "http://localhost:8000",
      fetchImpl: fetchMock,
    });

    const result = await client.list("access-token", {
      search: "Aurora",
      preferredContactChannel: "whatsapp",
      hasWhatsapp: true,
      sortBy: "full_name",
      sortOrder: "asc",
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8000/patients?search=Aurora&preferred_contact_channel=whatsapp&has_whatsapp=true&sort_by=full_name&sort_order=asc",
      expect.objectContaining({
        method: "GET",
      }),
    );
    expect(result[0].fullName).toBe("Paciente Aurora");
    expect(result[0].whatsappNumberValid).toBe(true);
    expect(result[0].nextSession).toEqual({
      id: "A",
      scheduledStartAt: "2026-03-20T11:00Z",
      status: "scheduled",
      patientResponse: "declined",
    });
  });

  it("requests only the next patient timeline page and maps the session reference", async () => {
    const fetchImpl = createFetchMock();
    fetchImpl.mockResolvedValue({
      ok: true,
      text: async () =>
        JSON.stringify([{ id: "evt", session_id: "A", event_type: "payment_updated" }]),
    } as Response);
    const api = createPatientsApiClient({ fetchImpl });
    const rows = await api.listTimelineEvents("test", "1", 30, 60);
    expect(fetchImpl.mock.calls[0][0]).toMatch(/patients\/1\/timeline-events\?limit=30&offset=60$/);
    expect(rows[0].sessionId).toBe("A");
  });

  it("updates patient with overwrite payload mapping", async () => {
    const fetchMock = createFetchMock();
    fetchMock.mockResolvedValue({
      ok: true,
      text: async () =>
        JSON.stringify({
          id: "patient-2",
          tenant_id: "tenant-1",
          full_name: "Paciente Atualizada",
          preferred_name: null,
          email: "atualizada@cori.dev",
          phone: "+5565988887777",
          birth_date: "1990-01-01",
          pronouns: null,
          emergency_contact_name: null,
          emergency_contact_phone: null,
          preferred_contact_channel: "email",
          preferred_contact_period: "morning",
          communication_notes: null,
          profile_source: "manual",
          whatsapp_number_valid: true,
          created_at: "2026-03-17T18:00:00Z",
          updated_at: "2026-03-17T21:00:00Z",
        }),
    } as Response);

    const client = createPatientsApiClient({
      baseUrl: "http://localhost:8000",
      fetchImpl: fetchMock,
    });

    const result = await client.update("access-token", "patient-2", {
      fullName: "Paciente Atualizada",
      email: "atualizada@cori.dev",
      phone: "+55 65 98888-7777",
      preferredContactChannel: "email",
      overwriteInitialRegistration: true,
      overwriteReason: "Dados anteriores desatualizados.",
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8000/patients/patient-2",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          full_name: "Paciente Atualizada",
          email: "atualizada@cori.dev",
          phone: "+55 65 98888-7777",
          preferred_contact_channel: "email",
          overwrite_initial_registration: true,
          overwrite_reason: "Dados anteriores desatualizados.",
        }),
      }),
    );
    expect(result.profileSource).toBe("manual");
  });

  it("throws typed error for API failures", async () => {
    const fetchMock = createFetchMock();
    fetchMock.mockResolvedValue({
      ok: false,
      status: 422,
      text: async () => JSON.stringify({ detail: "Sobrescrita exige justificativa." }),
    } as Response);

    const client = createPatientsApiClient({
      baseUrl: "http://localhost:8000",
      fetchImpl: fetchMock,
    });

    await expect(
      client.update("access-token", "patient-3", {
        fullName: "Paciente",
        overwriteInitialRegistration: true,
      }),
    ).rejects.toEqual(new PatientsApiError("Sobrescrita exige justificativa.", 422));
  });
});
