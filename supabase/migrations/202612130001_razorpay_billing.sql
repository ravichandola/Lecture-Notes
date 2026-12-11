-- Razorpay replaces Stripe. It has no checkout idempotency key and no customer portal, so the attempt
-- remembers the subscription it opened, and cancellation is driven from the console.
alter table notestream.checkout_attempts
  add column external_subscription text unique,
  add column checkout_url text;

-- First writer wins, so two clicks resume the same payment page.
create function public.ns_checkout_link(p_attempt uuid, p_subscription text, p_url text) returns jsonb
language sql security definer set search_path = '' as $$
  update notestream.checkout_attempts
    set external_subscription = coalesce(external_subscription, p_subscription), checkout_url = coalesce(checkout_url, p_url)
    where id = p_attempt returning to_jsonb(checkout_attempts);
$$;

create function public.ns_billing_subscription(p_workspace uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.external_subscription, 'status', s.status)
  from notestream.subscriptions s join notestream.workspaces w on w.id = s.workspace_id
  where w.id = p_workspace and w.personal_owner = p_user;
$$;

drop function public.ns_billing_customer(uuid, uuid);

revoke all on function public.ns_checkout_link(uuid, text, text), public.ns_billing_subscription(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.ns_checkout_link(uuid, text, text), public.ns_billing_subscription(uuid, uuid)
  to service_role;

-- A scheduled cancellation cannot be undone, and later webhooks do not repeat it.
create function notestream.keep_cancellation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.external_subscription = new.external_subscription and old.cancel_at_period_end then
    new.cancel_at_period_end := true;
  end if;
  return new;
end;
$$;
create trigger keep_cancellation before update on notestream.subscriptions
  for each row execute function notestream.keep_cancellation();

create or replace function public.ns_checkout_attempt(p_workspace uuid, p_user uuid, p_price text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_attempt notestream.checkout_attempts;
  v_subscription notestream.subscriptions;
begin
  perform 1 from notestream.workspaces where id = p_workspace and personal_owner = p_user and status = 'active' for update;
  if not found then raise sqlstate '42501' using message = 'Active personal workspace required.'; end if;
  select * into v_subscription from notestream.subscriptions where workspace_id = p_workspace;
  if v_subscription.status in ('active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'paused') then
    raise sqlstate '22023' using message = 'Cancel the existing subscription before starting a new one.';
  end if;
  select * into v_attempt from notestream.checkout_attempts where workspace_id = p_workspace and expires_at > now()
    order by created_at desc limit 1;
  if not found or v_attempt.id = v_subscription.attempt_id then
    insert into notestream.checkout_attempts (workspace_id, price_id, expires_at)
    values (p_workspace, p_price, now() + interval '24 hours 5 minutes') returning * into v_attempt;
  elsif v_attempt.price_id <> p_price then
    raise sqlstate '22023' using message = 'Resume the existing checkout using the same billing interval.';
  end if;
  return to_jsonb(v_attempt) || jsonb_build_object('customer', v_subscription.external_customer);
end;
$$;
