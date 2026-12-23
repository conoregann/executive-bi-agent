import { useState } from 'react';
import type { InvestigationOptions } from '@executive-bi/schemas';
import { Popover } from './popover.tsx';

/** The most customers one investigation accepts. */
const MAX_CUSTOMERS = 50;

export function CustomerPicker({
  customers,
  selected,
  disabled,
  onChange,
}: {
  customers: InvestigationOptions['customers'];
  /** No selection means every customer the user may see. */
  selected: readonly string[];
  disabled: boolean;
  onChange: (customerIds: readonly string[]) => void;
}) {
  const [search, setSearch] = useState('');
  const first = customers.find((item) => item.customerId === selected[0]);
  const label =
    selected.length === 0
      ? 'all customers'
      : selected.length === 1
        ? (first?.customerName ?? selected[0])
        : `${selected.length} customers`;
  const text = search.trim().toLowerCase();
  const matches = customers.filter(({ customerId, customerName }) =>
    `${customerName} ${customerId}`.toLowerCase().includes(text),
  );
  const full = selected.length >= MAX_CUSTOMERS;
  return (
    <Popover
      name="Choose customers"
      className="pick"
      disabled={disabled}
      label={
        <>
          <span className="sr-only">Customers: </span>
          {label}
        </>
      }
    >
      {(close) => (
        <>
          <input
            type="search"
            aria-label="Find a customer"
            placeholder="Find a customer"
            value={search}
            autoFocus
            onChange={(event) => setSearch(event.target.value)}
          />
          <ul className="customer-options">
            {matches.map(({ customerId, customerName }) => {
              const checked = selected.includes(customerId);
              return (
                <li key={customerId}>
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={full && !checked}
                      onChange={() =>
                        onChange(
                          checked
                            ? selected.filter((id) => id !== customerId)
                            : [...selected, customerId],
                        )
                      }
                    />
                    <span>
                      {customerName} <small>{customerId}</small>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {matches.length === 0 && <p>No customer matches.</p>}
          {full && <p>At most {MAX_CUSTOMERS} customers can be chosen.</p>}
          <div className="popover-actions">
            <button
              type="button"
              className="plain"
              disabled={selected.length === 0}
              onClick={() => onChange([])}
            >
              Use all customers
            </button>
            <button type="button" className="primary-button" onClick={close}>
              Done
            </button>
          </div>
        </>
      )}
    </Popover>
  );
}
