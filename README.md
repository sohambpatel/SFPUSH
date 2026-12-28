# Supplementary file 1: replication package
Requires Node.js 18 or later. No dependencies, no network access, no customer data.

- `emulator.js`: behavioural model of the EmployeeTime contract (not vendor software)
- `wrapper.js`: reference wrapper and the four delivery policies P0 to P3
- `conformance.js`: 18 conformance cases. Run `node conformance.js`
- `experiment.js`: 720 fault-injection runs, date-encoding and token-reuse experiments. Run `node experiment.js` (about 10 seconds); writes `results.json`
- `results.json`: results reported in the article

All random seeds are fixed. Workload proportions are assumptions, not production data.
- `plot_figures.py`: redraws Fig. 3 and Fig. 4 from `results.json` (needs Python 3 with matplotlib and numpy)

# Sample POC Request Contracts
All the contracts are included in the SF_SuccessFactors_Absence_Push_Design_POC.docx