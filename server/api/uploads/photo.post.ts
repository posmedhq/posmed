// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { uploadPhotoImage } from '../../media/upload-ops'

// Uploads one JPEG photo from the dashboard. The browser has already converted it to JPEG (longest side 2048 px).
export default defineEventHandler(async event => await uploadPhotoImage(event, await requireSessionActor(event)))
