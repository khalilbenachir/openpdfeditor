# End-to-end coverage by operation

Every operation needs an E2E test that opens a real corpus PDF, performs the action through the UI, downloads the result and checks the output PDF with `inspectPdf`. An operation is not done until its row says PASS.

| Operation | Test file | Status |
| --------- | --------- | ------ |
