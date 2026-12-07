// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { uploadPhotoImage } from '../../../media/upload-ops'

// Uploads one JPEG photo, max 8 MB. The body is the raw file. The id goes in photos at ingest.
export default defineEventHandler(async event => snakeKeys(await uploadPhotoImage(event, await requireApiKey(event))))
