// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { uploadCoverImage } from '../../../media/upload-ops'

// Uploads a JPEG or PNG cover, max 2 MB. The body is the raw file. The id is used as cover_upload_id.
export default defineEventHandler(async event => snakeKeys(await uploadCoverImage(event, await requireApiKey(event))))
