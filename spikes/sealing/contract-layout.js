/* global document */
/* Reuse the prototype's cells and wording; keep every contract section on page 1. */
(() => {
  const main = document.querySelector('.pb-contract');
  const cells = () =>
    [...main.querySelectorAll('th, td')]
      .map((cell) => cell.textContent.replace(/\s+/g, ' ').trim())
      .sort();
  const before = cells();
  const [trip, renter, driverVehicle] = [...main.children];
  const table = trip.querySelector('table');
  // Give the long flight/train value the wide column, alongside the short day count.
  const row = table.rows[2];
  const [daysLabel, days, flightLabel, flight] = [...row.cells];
  row.replaceChildren(flightLabel, flight, daysLabel, days);
  for (const section of [trip, renter]) {
    const columns = section.querySelectorAll('col');
    columns[0].style.width = '22mm';
    columns[2].style.width = '22mm';
    columns[3].style.width = section === trip ? '33mm' : '53mm';
  }
  for (const section of driverVehicle.children) {
    section.querySelector('col').style.width = '22mm';
  }
  if (JSON.stringify(before) !== JSON.stringify(cells())) {
    throw new Error('Page-1 layout lost or changed a label/value cell');
  }
})();
