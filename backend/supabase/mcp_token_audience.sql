-- Supabase custom access token hook for connected apps (docs/mcp-online.md).
--
-- Supabase gives a token issued to a connected app (Claude) the same audience
-- as a person's own session, so the online MCP server could not tell that it
-- was meant for it. This sets the audience to the server's address on those
-- tokens, which are the ones that carry `client_id`, and leaves every other
-- token exactly as it was. Every sign-in runs through it once it is switched
-- on, so it does nothing else and reads no table.
--
-- Run it in the SQL editor of the Supabase project, once per environment,
-- with that environment's address in place of the one below. It must be the
-- same, to the letter, as MCP_PUBLIC_URL on the MCP service. Then switch it on
-- under Authentication > Hooks > Customize Access Token (JWT) Claims.

create or replace function public.mcp_token_audience(event jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  if event -> 'claims' ->> 'client_id' is null then
    return event;
  end if;
  return jsonb_set(event, '{claims,aud}', to_jsonb('https://REPLACE-WITH-THE-MCP-ADDRESS/mcp'::text));
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.mcp_token_audience(jsonb) to supabase_auth_admin;
revoke execute on function public.mcp_token_audience(jsonb) from authenticated, anon, public;
