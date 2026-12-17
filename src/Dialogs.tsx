import { useState, type FormEvent } from 'react';
import { Archive, ArrowDownLeft, ArrowUpRight, Plus } from 'lucide-react';
import { type ViewProps, type DialogState, Modal, Thumb, LowList, low, AlertBox } from './shared';

export default function Dialogs({
  dialog,
  close,
  data,
  open,
  save,
  busy,
  error,
}: ViewProps & { dialog: DialogState; close: () => void; error: string }) {
  const person = dialog.kind === 'person' ? dialog.person : undefined;
  const item = dialog.kind === 'item' || dialog.kind === 'stock' ? dialog.item : undefined;
  const [id, setId] = useState(item?.id || data.items[0]?.id);
  const [direction, setDirection] = useState('receive');
  const [archive, setArchive] = useState(false);
  const [quantity, setQuantity] = useState('1');
  const current = data.items.find((i) => i.id === id);
  const { kind } = dialog;
  const title = archive
    ? 'Archive ' + (person ? 'employee' : 'item') + '?'
    : {
        person: person ? 'Edit employee' : 'Add employee',
        item: item ? 'Edit item' : 'Add item',
        stock: 'Update stock',
        profile: 'Edit profile',
        alerts: 'Low stock alerts',
      }[kind];
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const fields = Object.fromEntries(form);
    let done = false;
    if (archive)
      done = await save(
        person ? 'team' : 'inventory',
        { action: 'archive', id: person?.id || item?.id },
        'Archived',
      );
    else if (kind === 'profile') done = await save('profile', fields, 'Profile updated');
    else if (kind === 'person')
      done = await save(
        'team',
        { ...fields, action: person ? 'edit' : 'add', id: person?.id },
        person ? 'Employee updated' : 'Employee added',
      );
    else if (kind === 'stock')
      done = await save(
        'inventory',
        { id, action: direction, count: Number(quantity), note: String(fields.note).trim() },
        'Stock updated',
      );
    else if (kind === 'item')
      done = await save(
        'inventory',
        {
          ...fields,
          quantity: Number(fields.quantity),
          minimum: Number(fields.minimum),
          action: item ? 'edit' : 'add',
          id: item?.id,
        },
        item ? 'Item updated' : 'Item added',
      );
    if (done) close();
  };
  const label = archive
    ? 'Archive'
    : kind === 'stock'
      ? direction === 'issue'
        ? 'Issue stock'
        : 'Add stock'
      : kind === 'item' && !item
        ? 'Add item'
        : kind === 'person' && !person
          ? 'Add employee'
          : 'Save changes';
  return (
    <Modal title={title} close={close}>
      {kind === 'alerts' ? (
        <LowList items={data.items.filter(low)} open={open} />
      ) : (
        <form onSubmit={submit}>
          {archive ? (
            <p>
              {person?.name || item?.name} will be removed from active lists. Historical records will be
              kept. This cannot be undone.
            </p>
          ) : (
            <>
              {kind === 'profile' && (
                <label>
                  Display name
                  <input required name="name" maxLength={50} defaultValue={data.name} />
                </label>
              )}
              {kind === 'person' && (
                <>
                  <label>
                    Full name
                    <input
                      name="name"
                      required
                      maxLength={60}
                      defaultValue={person?.name}
                      placeholder="Employee name"
                    />
                  </label>
                  <label>
                    Role
                    <input
                      name="role"
                      required
                      maxLength={50}
                      defaultValue={person?.role}
                      placeholder="e.g. Drone pilot"
                    />
                  </label>
                  {!data.sample && (
                    <>
                      <label>
                        Employee login email (optional)
                        <input
                          type="email"
                          name="email"
                          placeholder="pilot@company.com"
                          defaultValue={person?.email || ''}
                        />
                      </label>
                      <small>
                        Ask the employee to register and verify their email first. Enter that address to
                        give them access. Leave it blank for attendance only or clear it to revoke
                        access.
                      </small>
                    </>
                  )}
                  {!person && (
                    <label>
                      Joining date
                      <input
                        name="joined"
                        type="date"
                        required
                        min="1900-01-01"
                        max={data.today}
                        defaultValue={data.today}
                      />
                    </label>
                  )}
                </>
              )}
              {kind === 'item' && (
                <>
                  <label>
                    Item name
                    <input
                      name="name"
                      required
                      maxLength={80}
                      defaultValue={item?.name}
                      placeholder="e.g. Drone battery"
                    />
                  </label>
                  <label>
                    SKU
                    <input
                      name="sku"
                      maxLength={32}
                      required
                      defaultValue={item?.sku}
                      placeholder="e.g. BAT-001"
                    />
                  </label>
                  <label>
                    Category
                    <input
                      name="category"
                      required
                      maxLength={40}
                      defaultValue={item?.category}
                      list="categories"
                      placeholder="Choose or enter a category"
                    />
                  </label>
                  <datalist id="categories">
                    {[...new Set(data.items.map((i) => i.category))].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </datalist>
                  <div className="split">
                    {!item && (
                      <label>
                        Opening quantity
                        <input
                          name="quantity"
                          type="number"
                          required
                          min="0"
                          max="9999999"
                          defaultValue={0}
                        />
                      </label>
                    )}
                    <label>
                      Minimum stock
                      <input
                        name="minimum"
                        type="number"
                        required
                        min="0"
                        max="9999999"
                        defaultValue={item?.minimum ?? 5}
                      />
                    </label>
                  </div>
                  <small>
                    {data.items.some((i) => i.master) &&
                      !item &&
                      'This item will stay on the website only. '}
                    Low stock alerts appear at or below this minimum.
                    {item && item.quantity > 0 ? ' Issue all remaining stock before archiving.' : ''}
                  </small>
                </>
              )}
              {kind === 'stock' && current && (
                <>
                  <div className="stock-mode">
                    <button
                      type="button"
                      aria-pressed={direction === 'receive'}
                      className={direction === 'receive' ? 'selected' : ''}
                      onClick={() => setDirection('receive')}
                    >
                      <ArrowDownLeft size={18} />
                      Stock in
                    </button>
                    <button
                      type="button"
                      aria-pressed={direction === 'issue'}
                      className={direction === 'issue' ? 'selected' : ''}
                      onClick={() => setDirection('issue')}
                    >
                      <ArrowUpRight size={18} />
                      Stock out
                    </button>
                  </div>
                  <label>
                    Inventory item
                    <select value={id} onChange={(e) => setId(Number(e.target.value))}>
                      {data.items.map((i) => (
                        <option value={i.id} key={i.id}>
                          {i.name} · {i.sku}
                        </option>
                      ))}
                    </select>
                  </label>
                  {current.master && (
                    <small>
                      {[current.master.room, current.master.model, current.master.unit]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  )}
                  <div className="row current">
                    <Thumb item={current} />
                    <span>
                      Available: <b>{current.quantity}</b>
                    </span>
                    <span>
                      After update:{' '}
                      <b>{current.quantity + (direction === 'receive' ? 1 : -1) * Number(quantity)}</b>
                    </span>
                  </div>
                  <label>
                    Quantity
                    <input
                      type="number"
                      min={1}
                      max={direction === 'issue' ? current.quantity : 9999999 - current.quantity}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Note (optional)
                    <input name="note" maxLength={150} placeholder="Supplier, employee or reason" />
                  </label>
                  {data.access === 'admin' && (
                    <button className="link" type="button" onClick={() => open({ kind: 'item' })}>
                      <Plus size={15} />
                      {data.items.some((i) => i.master)
                        ? 'Create a website-only item'
                        : 'Create a new item'}
                    </button>
                  )}
                </>
              )}
            </>
          )}
          <AlertBox message={error} />
          <div className="buttons actions">
            {!archive && (person || (kind === 'item' && item)) && (
              <button
                type="button"
                className="icon-btn danger"
                title="Archive"
                aria-label="Archive"
                disabled={!!item?.quantity || busy}
                onClick={() => setArchive(true)}
              >
                <Archive size={17} />
              </button>
            )}
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={archive ? () => setArchive(false) : close}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={'btn ' + (archive ? 'destructive' : 'primary')}
              disabled={busy}
            >
              {busy ? 'Saving…' : label}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
