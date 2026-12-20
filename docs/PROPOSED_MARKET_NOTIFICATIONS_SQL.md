# Защищённые RPC для уведомлений Pocu Market

**Миграция применена 20.12.2026**

SQL добавляет четыре функции в `public` и зарегистрирован как migration `market_notifications_bridge`. Таблицы, данные и RLS не менялись. Выполнять функции может только `service_role` из Edge Function после проверки Pocu ID. Валидация типа уведомления дополнительно отклоняет NULL.

```sql
create or replace function public.market_customer_notifications_v1(p_pocu_subject text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, market
as $$
declare
  v_notifications jsonb;
  v_unread_count bigint;
begin
  if p_pocu_subject is null or length(btrim(p_pocu_subject)) = 0 then
    raise exception using errcode = '22023', message = 'INVALID_SUBJECT';
  end if;

  select count(*)
    into v_unread_count
    from market.notifications n
    join market.customers c on c.id = n.customer_id
   where c.pocu_subject = p_pocu_subject
     and n.read_at is null;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', x.id,
        'type', x.type,
        'title', x.title,
        'body', x.body,
        'targetPath', x.target_path,
        'readAt', x.read_at,
        'createdAt', x.created_at
      ) order by x.created_at desc
    ),
    '[]'::jsonb
  )
    into v_notifications
    from (
      select n.id, n.type, n.title, n.body, n.target_path, n.read_at, n.created_at
        from market.notifications n
        join market.customers c on c.id = n.customer_id
       where c.pocu_subject = p_pocu_subject
       order by n.created_at desc
       limit 100
    ) x;

  return jsonb_build_object(
    'notifications', v_notifications,
    'unreadCount', v_unread_count
  );
end;
$$;

create or replace function public.market_customer_notifications_mark_read_v1(
  p_pocu_subject text,
  p_notification_ids uuid[] default null
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, market
as $$
declare
  v_updated integer;
begin
  if p_pocu_subject is null or length(btrim(p_pocu_subject)) = 0 then
    raise exception using errcode = '22023', message = 'INVALID_SUBJECT';
  end if;
  if p_notification_ids is not null and cardinality(p_notification_ids) > 100 then
    raise exception using errcode = '22023', message = 'TOO_MANY_NOTIFICATION_IDS';
  end if;

  update market.notifications n
     set read_at = now()
    from market.customers c
   where c.id = n.customer_id
     and c.pocu_subject = p_pocu_subject
     and n.read_at is null
     and (p_notification_ids is null or n.id = any(p_notification_ids));

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

create or replace function public.market_create_customer_notification_v1(
  p_customer_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_target_path text,
  p_dedupe_key text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, market
as $$
declare
  v_id uuid;
begin
  if p_customer_id is null
     or not exists (select 1 from market.customers c where c.id = p_customer_id) then
    raise exception using errcode = '22023', message = 'INVALID_CUSTOMER';
  end if;
  if p_type is null or p_type not in ('order_created', 'order_status', 'message') then
    raise exception using errcode = '22023', message = 'INVALID_NOTIFICATION_TYPE';
  end if;
  if p_title is null or length(btrim(p_title)) not between 1 and 160 then
    raise exception using errcode = '22023', message = 'INVALID_NOTIFICATION_TITLE';
  end if;
  if p_body is null or length(btrim(p_body)) not between 1 and 1000 then
    raise exception using errcode = '22023', message = 'INVALID_NOTIFICATION_BODY';
  end if;
  if p_dedupe_key is null or length(p_dedupe_key) not between 1 and 200 then
    raise exception using errcode = '22023', message = 'INVALID_DEDUPE_KEY';
  end if;
  if p_target_path is not null
     and p_target_path !~ '^/dashboard/[a-z0-9/_-]*$' then
    raise exception using errcode = '22023', message = 'INVALID_NOTIFICATION_TARGET';
  end if;

  insert into market.notifications (
    customer_id, type, title, body, target_path, dedupe_key
  )
  values (
    p_customer_id, p_type, btrim(p_title), btrim(p_body), p_target_path, p_dedupe_key
  )
  on conflict (customer_id, dedupe_key) do nothing
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.market_notification_order_context_v1(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, market
as $$
  select jsonb_build_object(
    'customerId', o.customer_id,
    'orderNumber', o.order_number::text,
    'status', o.status
  )
  from market.orders o
  where o.id = p_order_id;
$$;

revoke all on function public.market_customer_notifications_v1(text) from public, anon, authenticated;
revoke all on function public.market_customer_notifications_mark_read_v1(text, uuid[]) from public, anon, authenticated;
revoke all on function public.market_create_customer_notification_v1(uuid, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.market_notification_order_context_v1(uuid) from public, anon, authenticated;

grant execute on function public.market_customer_notifications_v1(text) to service_role;
grant execute on function public.market_customer_notifications_mark_read_v1(text, uuid[]) to service_role;
grant execute on function public.market_create_customer_notification_v1(uuid, text, text, text, text, text) to service_role;
grant execute on function public.market_notification_order_context_v1(uuid) to service_role;
```

## Что заработает после применения и публикации Edge Function

- Получение последних 100 уведомлений и общего количества непрочитанных.
- Отметка одного или всех уведомлений как прочитанных.
- Автоматическое уведомление после оформления заказа.
- Уведомление об изменении статуса заказа.
- Уведомление об ответе администратора; внутренние заметки клиенту не отправляются.
- Повторная доставка одного события не создаёт дубликаты благодаря существующему уникальному индексу `(customer_id, dedupe_key)`.

SQL не создаёт тестовых уведомлений и не меняет существующие записи.